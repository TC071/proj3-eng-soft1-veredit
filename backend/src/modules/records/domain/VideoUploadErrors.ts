/**
 * D98 (REQ 09 em modo cliente): erros da ingestão de vídeo enviado pelo navegador do usuário.
 * O controller traduz cada um em um código HTTP; as validações acontecem antes de reservar crédito.
 */

/** Limites do upload de vídeo (D98). */
export const VIDEO_UPLOAD_MIME_TYPE = 'video/webm';
export const VIDEO_UPLOAD_MAX_BYTES = 52_428_800; // 50 MiB
export const VIDEO_UPLOAD_MAX_DURATION_MS = 120_000; // 2 min

/** O registro não é do tipo VIDEO: só vídeo aceita upload. Responde 400. */
export class WrongCaptureTypeForUploadError extends Error {
  constructor() {
    super('Este registro não é do tipo vídeo: só registros de vídeo aceitam o envio de gravação.');
    this.name = 'WrongCaptureTypeForUploadError';
  }
}

/** O arquivo enviado não é `video/webm`. Responde 415. */
export class UnsupportedVideoMimeTypeError extends Error {
  constructor(mimeType: string) {
    super(`Formato de vídeo não suportado (${mimeType || 'desconhecido'}): envie um arquivo ${VIDEO_UPLOAD_MIME_TYPE}.`);
    this.name = 'UnsupportedVideoMimeTypeError';
  }
}

/** O arquivo passa de 50 MiB. Responde 413. */
export class VideoTooLargeError extends Error {
  constructor() {
    super(`O vídeo excede o limite de ${VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} MB.`);
    this.name = 'VideoTooLargeError';
  }
}

/** A duração declarada é zero, negativa ou passa de 2 minutos. Responde 400. */
export class VideoDurationOutOfRangeError extends Error {
  constructor() {
    super(`A duração da gravação deve ser maior que zero e de no máximo ${VIDEO_UPLOAD_MAX_DURATION_MS / 1000} segundos.`);
    this.name = 'VideoDurationOutOfRangeError';
  }
}
