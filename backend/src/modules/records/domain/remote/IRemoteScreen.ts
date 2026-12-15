import { RemoteFrame, RemoteInputEvent } from './RemoteTypes';

/** Aviso de estado da página remota (endereço atual, título, fim da sessão, bloqueio). */
export type RemoteScreenNotice =
  | { type: 'navigated'; url: string; atUtc: string }
  | { type: 'blocked'; message: string }
  | { type: 'closed'; reason: string }
  /** D117: a gravação atingiu o tempo máximo e parou; falta o usuário (ou o servidor) concluir. */
  | { type: 'recording-limit'; maxDurationMs: number };

/**
 * Tela ao vivo do navegador remoto (D01, D117).
 * - I (Interface Segregation): só o canal ao vivo depende dela; a gravação fica em IRemoteRecorder.
 * - D (Dependency Inversion): o canal não conhece Puppeteer nem CDP.
 */
export interface IRemoteScreen {
  /** Assina os quadros. Devolve a função que cancela a assinatura. */
  onFrame(listener: (frame: RemoteFrame) => void): () => void;
  /** Assina os avisos (navegação, bloqueio, fim). Devolve a função que cancela. */
  onNotice(listener: (notice: RemoteScreenNotice) => void): () => void;
  /** Repassa um evento de entrada para a página. Navegação já chega conferida pela política de URL. */
  dispatch(event: RemoteInputEvent): Promise<void>;
  /** Endereço atual da página. */
  currentUrl(): string;
}
