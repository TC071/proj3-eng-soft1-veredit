import { TokenPayload } from './TokenPayload';

/**
 * Emissão de tokens JWT no login (ADR 2).
 * - I (Interface Segregation): separada de IAuthTokenVerifier; quem emite token
 *   não depende da validação, e vice-versa.
 * - D (Dependency Inversion): isola a biblioteca jsonwebtoken do domínio.
 */
export interface TokenOptions {
  /**
   * Expiração fixa. Sem ela, o token vale o tempo padrão a partir de agora. A troca de
   * organização usa a do token anterior: trocar não estende a sessão (D73).
   */
  expiresAt?: Date;
}

export interface ITokenGenerator {
  generateToken(payload: TokenPayload, options?: TokenOptions): string;
}
