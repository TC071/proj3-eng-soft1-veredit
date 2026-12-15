/**
 * D118: captura de tela em baixa integridade. O navegador do usuário tira um quadro da tela que ele
 * escolheu (getDisplayMedia), gera um PNG e o envia. Limites e erros da ingestão; as validações
 * acontecem antes de travar o registro e de reservar crédito.
 */

export const SCREENSHOT_UPLOAD_MIME_TYPE = 'image/png';
export const SCREENSHOT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024; // 10 MiB

/** Assinatura de todo arquivo PNG (8 bytes). */
export const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** O registro não é de captura de tela. Responde 400. */
export class WrongCaptureTypeForScreenshotUploadError extends Error {
  constructor() {
    super('Este registro não é de captura de tela: só registros de captura de tela aceitam o envio de imagem.');
    this.name = 'WrongCaptureTypeForScreenshotUploadError';
  }
}

/** O arquivo enviado não declara `image/png`. Responde 415. */
export class UnsupportedScreenshotMimeTypeError extends Error {
  constructor(mimeType: string) {
    super(`Formato de imagem não suportado (${mimeType || 'desconhecido'}): envie um arquivo ${SCREENSHOT_UPLOAD_MIME_TYPE}.`);
    this.name = 'UnsupportedScreenshotMimeTypeError';
  }
}

/** O conteúdo não começa com a assinatura do PNG. Responde 415. */
export class ScreenshotContentNotPngError extends Error {
  constructor() {
    super(`O conteúdo enviado não é uma imagem PNG: envie um arquivo ${SCREENSHOT_UPLOAD_MIME_TYPE}.`);
    this.name = 'ScreenshotContentNotPngError';
  }
}

/** O arquivo chegou vazio. Responde 400. */
export class EmptyScreenshotError extends Error {
  constructor() {
    super('A imagem enviada está vazia.');
    this.name = 'EmptyScreenshotError';
  }
}

/** O arquivo passa de 10 MiB. Responde 413. */
export class ScreenshotTooLargeError extends Error {
  constructor() {
    super(`A imagem excede o limite de ${SCREENSHOT_UPLOAD_MAX_BYTES / (1024 * 1024)} MB.`);
    this.name = 'ScreenshotTooLargeError';
  }
}

/**
 * Mesma janela da D99: a data declarada da captura não pode estar no futuro nem ser anterior à
 * criação do registro (tolerância de 5 min de relógio). Responde 400.
 */
export class CapturedAtOutOfRangeError extends Error {
  constructor() {
    super('A data da captura está fora do intervalo possível: ela não pode estar no futuro nem ser anterior à criação do registro.');
    this.name = 'CapturedAtOutOfRangeError';
  }
}
