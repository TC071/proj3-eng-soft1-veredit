import { decodeRemoteFrame, RemoteFrameHeader } from './remoteFrameCodec';

export type RemoteNotice =
  | { type: 'navigated'; url: string; atUtc: string }
  | { type: 'blocked'; message: string }
  /** D117: a gravação chegou ao tempo máximo; a tela conclui (Parar). */
  | { type: 'recording-limit'; maxDurationMs: number }
  | { type: 'closed'; reason: string };

export interface RemoteReadyInfo {
  sessionId: string;
  recordId: string;
  viewport: { width: number; height: number };
  url: string;
  /** Gravação em andamento quando o canal (re)conectou. */
  recording: boolean;
}

export interface RemoteClientHandlers {
  onReady(info: RemoteReadyInfo): void;
  onFrame(header: RemoteFrameHeader, jpeg: Blob, bytes: number): void;
  onNotice(notice: RemoteNotice): void;
  onClose(code: number, reason: string): void;
}

/** Códigos de fechamento do servidor (RemoteSessionWsGateway). */
export const REMOTE_CLOSE = { unauthorized: 4401, notFound: 4404, sessionEnded: 4000 } as const;

/** O mínimo do WebSocket do navegador que o cliente usa (L: o teste troca por um dublê). */
export interface SocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

const OPEN = 1;
const PING_MS = 10_000;

export interface RemoteClientEnvironment {
  createSocket(url: string): SocketLike;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const browserEnvironment = (): RemoteClientEnvironment => ({
  createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
  setInterval: (fn, ms) => window.setInterval(fn, ms),
  clearInterval: (handle) => window.clearInterval(handle as number),
});

/** Endereço do canal: o mesmo host da API, trocando http(s) por ws(s). */
export function remoteSocketUrl(apiBaseUrl: string): string {
  return `${apiBaseUrl.replace(/^http/, 'ws')}/remote-sessions/ws`;
}

/** Mensagem de texto do servidor → evento para a tela; null se não for do protocolo. */
export function parseServerMessage(raw: string): { type: 'ready'; info: RemoteReadyInfo } | { type: 'notice'; notice: RemoteNotice } | null {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data?.type === 'ready' && typeof data.sessionId === 'string') {
    return {
      type: 'ready',
      info: {
        sessionId: data.sessionId,
        recordId: String(data.recordId ?? ''),
        viewport: data.viewport ?? { width: 1280, height: 720 },
        url: typeof data.url === 'string' ? data.url : '',
        recording: data.recording === true,
      },
    };
  }
  if (data?.type === 'notice' && data.notice && typeof data.notice.type === 'string') return { type: 'notice', notice: data.notice };
  return null;
}

/**
 * D01, D117: canal WebSocket com o navegador remoto. O token vai na primeira mensagem, nunca na
 * URL. S: só fala o protocolo; o painel decide o que mostrar. D: o WebSocket e os timers entram
 * pelo ambiente, para o teste no Node (D104).
 */
export class RemoteBrowserClient {
  private ws: SocketLike | null = null;
  private pingTimer: unknown = null;

  constructor(
    private readonly url: string,
    private readonly handlers: RemoteClientHandlers,
    private readonly env: RemoteClientEnvironment = browserEnvironment()
  ) {}

  connect(token: string): void {
    this.close();
    const ws = this.env.createSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
      // Mantém o canal vivo em proxies que fecham conexões paradas
      this.pingTimer = this.env.setInterval(() => this.send({ type: 'ping', t: Date.now() }), PING_MS);
    };
    ws.onmessage = (message) => {
      if (message.data instanceof ArrayBuffer) {
        const decoded = decodeRemoteFrame(message.data);
        if (decoded) this.handlers.onFrame(decoded.header, new Blob([decoded.jpeg], { type: 'image/jpeg' }), message.data.byteLength);
        return;
      }
      if (typeof message.data !== 'string') return;
      const parsed = parseServerMessage(message.data);
      if (parsed?.type === 'ready') this.handlers.onReady(parsed.info);
      else if (parsed?.type === 'notice') this.handlers.onNotice(parsed.notice);
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return; // canal antigo, já substituído
      this.stopPing();
      this.ws = null;
      this.handlers.onClose(event.code, event.reason);
    };
  }

  get connected(): boolean {
    return this.ws?.readyState === OPEN;
  }

  send(message: object): void {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(message));
  }

  /** Fecha o canal sem avisar o painel (foi ele quem pediu). */
  close(): void {
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
  }

  private stopPing(): void {
    if (this.pingTimer !== null) this.env.clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}
