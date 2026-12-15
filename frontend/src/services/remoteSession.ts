import { API_BASE_URL, apiRequest, getStoredToken } from './api';

/**
 * D117: rotas REST do navegador remoto (gravação de vídeo em alta integridade).
 * Só chama a API (S); o painel decide o que mostrar.
 */

export interface RemoteSessionOpened {
  sessionId: string;
  recordId: string;
  viewport: { width: number; height: number };
  currentUrl: string;
  reused: boolean;
  recording: boolean;
  maxRecordingMs: number;
}

export function openRemoteSession(recordId: string): Promise<RemoteSessionOpened> {
  return apiRequest('/remote-sessions', { method: 'POST', body: JSON.stringify({ recordId }) });
}

/**
 * Abertura compartilhada: enquanto um pedido de abertura do registro está em voo, quem pedir de
 * novo recebe a mesma promessa. O StrictMode do React monta o painel duas vezes; sem isso, o
 * segundo pedido chegava com o navegador ainda abrindo e recebia 409.
 */
export function createSharedOpener(open: (recordId: string) => Promise<RemoteSessionOpened> = openRemoteSession) {
  const inFlight = new Map<string, Promise<RemoteSessionOpened>>();
  return (recordId: string): Promise<RemoteSessionOpened> => {
    const pending = inFlight.get(recordId);
    if (pending) return pending;
    const request = open(recordId).finally(() => inFlight.delete(recordId));
    inFlight.set(recordId, request);
    return request;
  };
}

/** Gravar: trava o registro e reserva o crédito no servidor. */
export function startRemoteRecording(): Promise<{ recordId: string; startedAtUtc: string; maxRecordingMs: number }> {
  return apiRequest('/remote-sessions/recording', { method: 'POST' });
}

/** Parar: o servidor conclui a evidência e devolve o registro COMPLETED. */
export async function stopRemoteRecording(): Promise<any> {
  const data = await apiRequest('/remote-sessions/recording', { method: 'DELETE' });
  return data.record;
}

/** Cancelar: destrói a sessão; uma gravação em andamento é descartada e o crédito volta. */
export async function closeRemoteSession(): Promise<void> {
  await apiRequest('/remote-sessions', { method: 'DELETE' });
}

/**
 * Saída da tela (fechar a aba, navegar para fora): o pedido precisa sobreviver à página, por isso
 * `keepalive`. Sem resposta para tratar; o tempo limite do servidor cobre o caso de falhar.
 */
export function closeRemoteSessionOnExit(): void {
  const token = getStoredToken();
  if (!token) return;
  try {
    void fetch(`${API_BASE_URL}/remote-sessions`, {
      method: 'DELETE',
      keepalive: true,
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  } catch {
    // navegador sem keepalive: o servidor expira a sessão
  }
}

export interface CloserTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * O painel desmontou: fecha a sessão daqui a pouco, a menos que um painel do mesmo registro monte
 * de novo antes (StrictMode do React desmonta e monta na hora; sem isso, o DELETE da desmontagem
 * derrubaria a sessão que a montagem seguinte acabou de reaproveitar).
 */
export class DeferredRemoteSessionCloser {
  private pending: { handle: unknown } | null = null;

  constructor(
    private readonly close: () => void = closeRemoteSessionOnExit,
    private readonly delayMs = 400,
    private readonly timers: CloserTimers = {
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (handle) => window.clearTimeout(handle as number),
    }
  ) {}

  schedule(): void {
    this.flush();
    const handle = this.timers.setTimeout(() => {
      this.pending = null;
      this.close();
    }, this.delayMs);
    this.pending = { handle };
  }

  /**
   * Um painel montou: o fechamento pendente é descartado. Se for de outro registro, o próprio
   * `openRemoteSession` do novo registro já encerra a sessão anterior no servidor (uma por usuário);
   * um DELETE atrasado derrubaria a sessão nova.
   */
  cancel(): boolean {
    if (!this.pending) return false;
    this.timers.clearTimeout(this.pending.handle);
    this.pending = null;
    return true;
  }

  /** Fecha já o que estava pendente (outro registro, ou a página saindo). */
  flush(): void {
    if (!this.pending) return;
    this.timers.clearTimeout(this.pending.handle);
    this.pending = null;
    this.close();
  }
}
