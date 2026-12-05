/** REQ 03: e-mail ou senha errados. A mesma mensagem para os dois casos (não revela se o e-mail tem conta). */
export class InvalidCredentialsError extends Error {
  constructor() {
    super('Credenciais inválidas.');
    this.name = 'InvalidCredentialsError';
  }
}
