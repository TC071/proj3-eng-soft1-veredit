import { VerifiedToken } from './TokenPayload';

/**
 * Validação de tokens JWT sem consultar o banco (ADR 5), usada pelo C17.
 * - I (Interface Segregation): o validador de token só conhece verifyToken e não
 *   depende da emissão de tokens nem da lógica de cadastro/login.
 * - D (Dependency Inversion): isola a biblioteca jsonwebtoken do domínio.
 */
export interface IAuthTokenVerifier {
  /** Assinatura e validade. Tokens sem jti (emitidos antes do E-10) são recusados. */
  verifyToken(token: string): VerifiedToken | null;
}
