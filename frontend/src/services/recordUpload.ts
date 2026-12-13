import { apiMultipart } from './api';

/**
 * REQ 09 em modo cliente (D98, D103): envia o vídeo gravado no navegador para
 * `POST /api/records/:recordId/upload`. Só envia (S): não grava e não exibe nada.
 * Recebe só o que precisa (I): nada de AuthContext nem organização ativa.
 */

/** Limite do backend (D98): 50 MiB. */
export const VIDEO_UPLOAD_MAX_BYTES = 52_428_800;

export interface UploadVideoInput {
  recordId: string;
  blob: Blob;
  declaredDurationMs: number;
  /** Início da gravação; vai como ISO 8601 em UTC (com `Z`), como o backend exige (D99). */
  recordedAtUtc: Date;
}

/** Tipo do problema, para a tela decidir o que oferecer (tentar de novo, regravar, carteira). */
export type VideoUploadErrorKind =
  | 'insufficient-credits' // 402: sem saldo
  | 'too-large' // 413 ou blob acima de 50 MiB antes do envio
  | 'unsupported-format' // 415: o navegador não gerou WebM
  | 'invalid' // 400: arquivo vazio, duração ou data fora da faixa, campo inválido
  | 'conflict' // 409: envio em andamento ou registro já concluído
  | 'not-allowed' // 403/404: o registro não é seu ou não está na organização ativa
  | 'session' // 401: sessão expirada
  | 'retryable'; // rede, 422 (falha interna do envio, crédito estornado) ou 5xx

export class VideoUploadError extends Error {
  constructor(
    message: string,
    readonly kind: VideoUploadErrorKind,
    readonly status?: number
  ) {
    super(message);
    this.name = 'VideoUploadError';
  }

  /** O mesmo vídeo pode ser enviado de novo (a gravação continua na memória). */
  get retryable(): boolean {
    return this.kind === 'retryable' || this.kind === 'insufficient-credits' || this.kind === 'conflict';
  }
}

const MAX_MB = VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024);

export const TOO_LARGE_MESSAGE = `Seu vídeo passou de ${MAX_MB} MB. Grave menos tempo ou com menos movimento na tela.`;
const NETWORK_MESSAGE =
  'Não foi possível enviar o vídeo. Confira sua conexão e tente de novo: a gravação continua aqui.';
const SERVER_MESSAGE =
  'O servidor não conseguiu concluir o envio. Tente de novo: a gravação continua aqui.';
const INSUFFICIENT_CREDITS_MESSAGE =
  'Sem créditos para concluir o envio. Adicione créditos na carteira e tente enviar de novo.';

function unsupportedFormatMessage(mimeType: string): string {
  return `Formato de vídeo não aceito. Este navegador gerou ${mimeType || 'um formato desconhecido'}; use Chrome ou Edge recentes.`;
}

/** Envia o vídeo e devolve o registro concluído. Lança VideoUploadError com a mensagem para a tela. */
export async function uploadVideoEvidence(input: UploadVideoInput): Promise<any> {
  // Avisa antes de mandar 50 MB pela rede só para receber 413
  if (input.blob.size > VIDEO_UPLOAD_MAX_BYTES) throw new VideoUploadError(TOO_LARGE_MESSAGE, 'too-large');

  const form = new FormData();
  form.append('declaredDurationMs', String(Math.round(input.declaredDurationMs)));
  form.append('recordedAtUtc', input.recordedAtUtc.toISOString());
  // O arquivo por último: os campos de texto chegam antes no multipart
  form.append('file', input.blob, 'evidence.webm');

  let result: { status: number; ok: boolean; data: any };
  try {
    result = await apiMultipart(`/records/${encodeURIComponent(input.recordId)}/upload`, form);
  } catch {
    throw new VideoUploadError(NETWORK_MESSAGE, 'retryable');
  }

  const { status, ok, data } = result;
  if (ok) return data.record;

  const serverMessage: string | undefined = typeof data?.error === 'string' && data.error ? data.error : undefined;
  if (status === 402) throw new VideoUploadError(INSUFFICIENT_CREDITS_MESSAGE, 'insufficient-credits', status);
  if (status === 413) throw new VideoUploadError(TOO_LARGE_MESSAGE, 'too-large', status);
  if (status === 415) throw new VideoUploadError(unsupportedFormatMessage(input.blob.type), 'unsupported-format', status);
  // 400: as mensagens do backend já são específicas e em português (EmptyVideoError,
  // RecordedAtOutOfRangeError, VideoDurationOutOfRangeError, WrongCaptureTypeForUploadError...)
  if (status === 400) throw new VideoUploadError(serverMessage ?? 'O envio foi recusado pelo servidor.', 'invalid', status);
  if (status === 409) throw new VideoUploadError(serverMessage ?? 'Este registro já está em uso.', 'conflict', status);
  if (status === 401) throw new VideoUploadError('Sua sessão expirou. Entre de novo para enviar o vídeo.', 'session', status);
  if (status === 403 || status === 404) {
    throw new VideoUploadError(serverMessage ?? 'Você não pode enviar vídeo para este registro.', 'not-allowed', status);
  }
  // 422 (falha interna, crédito estornado, C-03) e 5xx: dá para tentar de novo sem regravar
  throw new VideoUploadError(status === 422 && serverMessage ? `${serverMessage} A gravação continua aqui.` : SERVER_MESSAGE, 'retryable', status);
}
