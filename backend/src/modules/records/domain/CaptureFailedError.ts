/**
 * Lançado quando a captura termina sem uma prova válida: erro de navegação, tempo esgotado
 * ou página que respondeu com erro HTTP (4xx/5xx). O registro fica FAILED com o motivo (D10).
 */
export class CaptureFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptureFailedError';
  }
}
