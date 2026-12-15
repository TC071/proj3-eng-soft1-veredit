import { apiMultipart } from './api';
import { VideoUploadError, VideoUploadErrorKind } from './recordUpload';
import { FRAME_TOO_LARGE_MESSAGE, SCREENSHOT_MAX_BYTES } from '../hooks/screenFrameGrabber';

/**
 * D118: envia o quadro PNG capturado no navegador para `POST /api/records/:recordId/upload-screenshot`.
 * Só envia (S). Os erros têm os mesmos tipos do envio de vídeo, para a tela tratar igual
 * (tentar de novo, capturar de novo, carteira).
 */

export type ScreenshotUploadErrorKind = VideoUploadErrorKind;

/** Mesmo comportamento do erro de envio de vídeo (o painel lê `kind`, `retryable` e a mensagem). */
export class ScreenshotUploadError extends VideoUploadError {
  constructor(message: string, kind: ScreenshotUploadErrorKind, status?: number) {
    super(message, kind, status);
    this.name = 'ScreenshotUploadError';
  }
}

export interface UploadScreenshotInput {
  recordId: string;
  blob: Blob;
  /** Instante do quadro; vai em ISO 8601 UTC, na mesma janela de horário do vídeo (D99). */
  capturedAtUtc: Date;
}

const NETWORK_MESSAGE = 'Não foi possível enviar a imagem. Confira sua conexão e tente de novo: a captura continua aqui.';
const SERVER_MESSAGE = 'O servidor não conseguiu concluir o envio. Tente de novo: a captura continua aqui.';
const INSUFFICIENT_CREDITS_MESSAGE = 'Sem créditos para concluir o envio. Adicione créditos na carteira e tente enviar de novo.';

/** Envia o PNG e devolve o registro concluído. Lança ScreenshotUploadError com a mensagem para a tela. */
export async function uploadScreenshotEvidence(input: UploadScreenshotInput): Promise<any> {
  if (input.blob.size > SCREENSHOT_MAX_BYTES) throw new ScreenshotUploadError(FRAME_TOO_LARGE_MESSAGE, 'too-large');

  const form = new FormData();
  form.append('capturedAtUtc', input.capturedAtUtc.toISOString());
  form.append('file', input.blob, 'evidence.png');

  let result: { status: number; ok: boolean; data: any };
  try {
    result = await apiMultipart(`/records/${encodeURIComponent(input.recordId)}/upload-screenshot`, form);
  } catch {
    throw new ScreenshotUploadError(NETWORK_MESSAGE, 'retryable');
  }

  const { status, ok, data } = result;
  if (ok) return data.record;
  const serverMessage: string | undefined = typeof data?.error === 'string' && data.error ? data.error : undefined;
  if (status === 402) throw new ScreenshotUploadError(INSUFFICIENT_CREDITS_MESSAGE, 'insufficient-credits', status);
  if (status === 413) throw new ScreenshotUploadError(FRAME_TOO_LARGE_MESSAGE, 'too-large', status);
  if (status === 415) {
    throw new ScreenshotUploadError(serverMessage ?? 'A imagem não está em PNG. Capture de novo.', 'unsupported-format', status);
  }
  if (status === 400) throw new ScreenshotUploadError(serverMessage ?? 'O envio foi recusado pelo servidor.', 'invalid', status);
  if (status === 409) throw new ScreenshotUploadError(serverMessage ?? 'Este registro já está em uso.', 'conflict', status);
  if (status === 401) throw new ScreenshotUploadError('Sua sessão expirou. Entre de novo para enviar a imagem.', 'session', status);
  if (status === 403 || status === 404) {
    throw new ScreenshotUploadError(serverMessage ?? 'Você não pode enviar imagem para este registro.', 'not-allowed', status);
  }
  throw new ScreenshotUploadError(
    status === 422 && serverMessage ? `${serverMessage} A captura continua aqui.` : SERVER_MESSAGE,
    'retryable',
    status
  );
}
