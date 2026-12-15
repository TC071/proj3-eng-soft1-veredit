import { IntegrityLevel } from './IntegrityLevel';

/** Os dois modos de captura de tela (D116): pelo servidor (alta) ou enviada pelo navegador (baixa). */
export type ScreenCaptureOrigin = 'SERVER_CAPTURE' | 'CLIENT_UPLOAD';

export interface ScreenCaptureCompletedNotification {
  userId: string;
  recordId: string;
  recordTitle: string;
  /** Endereço pedido (alta) ou declarado pelo usuário (baixa) */
  targetUrl: string;
  sha256Hash: string;
  capturedAt: Date;
  origin: ScreenCaptureOrigin;
  integrityLevel: IntegrityLevel;
  /** Código HTTP da página, quando o servidor capturou e o registrou no CaptureInfo */
  httpStatus?: number;
}

/**
 * REQ 11 (C05, ADR 8, EM-01): porta para enfileirar o e-mail de captura de tela concluída.
 * Princípio I: porta própria, separada da IRecordingNotifier (vídeo), porque os dados e o texto
 * de cada aviso são diferentes. Princípio D: o ciclo depende desta interface, e o adaptador que
 * fala com o módulo de identidade fica na infra.
 */
export interface IScreenCaptureNotifier {
  notifyScreenCaptureCompleted(data: ScreenCaptureCompletedNotification): Promise<void>;
}
