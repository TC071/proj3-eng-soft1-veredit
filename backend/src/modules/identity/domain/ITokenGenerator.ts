import { TokenPayload } from './TokenPayload';

/**
 * Emissão de tokens JWT no login (ADR 2).
 * - I (Interface Segregation): separada de IAuthTokenVerifier; quem emite token
 *   não depende da validação, e vice-versa.
 * - D (Dependency Inversion): isola a biblioteca jsonwebtoken do domínio.
 */
export interface ITokenGenerator {
  generateToken(payload: TokenPayload): string;
}
