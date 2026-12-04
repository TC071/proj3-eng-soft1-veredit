/**
 * Lançado quando o endereço pedido não pode ser capturado: esquema diferente de http/https,
 * URL malformada ou destino (direto ou por redirecionamento) numa rede interna ou reservada.
 * Proteção contra SSRF exigida pelo C11 da arquitetura (ADR 3).
 */
export class TargetUrlNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TargetUrlNotAllowedError';
  }
}
