/**
 * REQ 02: o link de redefinição não existe, já foi usado, foi substituído por um mais novo
 * ou expirou. A mensagem é a mesma nos quatro casos, para não dar pistas sobre o token.
 */
export class InvalidResetTokenError extends Error {
  /** Código estável que o frontend usa para oferecer "Pedir um novo link" */
  public readonly code = 'INVALID_OR_EXPIRED_TOKEN';

  constructor() {
    super('Link inválido ou expirado. Peça um novo.');
    this.name = 'InvalidResetTokenError';
  }
}
