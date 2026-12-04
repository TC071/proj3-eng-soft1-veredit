import { VerifiedToken } from './TokenPayload';

/**
 * E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso.
 * Um token revogado continua com assinatura válida, mas o validador (C17) o recusa.
 *
 * Duas formas de revogar:
 * - um token só, pelo jti (logout);
 * - todos os tokens de um usuário emitidos até um instante (redefinição de senha, D48).
 *
 * Princípio D: o middleware e os casos de uso não sabem onde a lista fica
 * (Postgres no piloto; Redis quando o C18 chegar, como prevê a arquitetura).
 */
export interface ITokenRevocationList {
  /** Revoga o token até `expiresAt`. Revogar de novo o mesmo token não é erro. */
  revoke(jti: string, userId: string, expiresAt: Date): Promise<void>;
  /**
   * Revoga todos os tokens do usuário emitidos até `issuedUpTo`, inclusive.
   * Um corte mais antigo que o já gravado não o desfaz.
   */
  revokeAllForUser(userId: string, issuedUpTo: Date): Promise<void>;
  /** O token foi revogado pelo jti ou emitido antes de um corte do usuário? */
  isRevoked(token: Pick<VerifiedToken, 'jti' | 'userId' | 'issuedAt'>): Promise<boolean>;
}
