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

/**
 * D99: assinatura EBML do início de todo arquivo WebM/Matroska. Basta conferir esses 4 bytes para
 * recusar um arquivo que só declara `video/webm` no cabeçalho da parte, mas é outra coisa.
 */
export const WEBM_EBML_SIGNATURE: readonly number[] = [0x1a, 0x45, 0xdf, 0xa3];

/** D99: tolerância de relógio entre o navegador e o servidor na data da gravação. */
export const RECORDED_AT_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** D99: o arquivo chegou vazio (por exemplo, o MediaRecorder falhou e gerou um blob de 0 bytes). Responde 400. */
export class EmptyVideoError extends Error {
  constructor() {
    super('O arquivo de vídeo enviado está vazio.');
    this.name = 'EmptyVideoError';
  }
}

/** D99: o conteúdo não começa com a assinatura do WebM, embora o mime declarado seja `video/webm`. Responde 415. */
export class VideoContentNotWebmError extends Error {
  constructor() {
    super(`O conteúdo enviado não é um vídeo WebM: envie um arquivo ${VIDEO_UPLOAD_MIME_TYPE}.`);
    this.name = 'VideoContentNotWebmError';
  }
}

/**
 * D99: a data da gravação está fora da janela possível: no futuro, antes de o registro ser criado,
 * ou com o fim da gravação (data + duração) depois de agora. Tolerância de 5 min. Responde 400.
 */
export class RecordedAtOutOfRangeError extends Error {
  constructor() {
    super(
      'A data da gravação está fora do intervalo possível: ela não pode estar no futuro, ser anterior à criação do registro, nem terminar depois do envio.'
    );
    this.name = 'RecordedAtOutOfRangeError';
  }
}
