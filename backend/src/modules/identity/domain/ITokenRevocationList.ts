/**
 * E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso.
 * Um token revogado continua com assinatura válida, mas o validador (C17) o recusa.
 *
 * Princípio D: o middleware e o caso de uso de logout não sabem onde a lista fica
 * (Postgres no piloto; Redis quando o C18 chegar, como prevê a arquitetura).
 */
export interface ITokenRevocationList {
  /** Revoga o token até `expiresAt`. Revogar de novo o mesmo token não é erro. */
  revoke(jti: string, userId: string, expiresAt: Date): Promise<void>;
  isRevoked(jti: string): Promise<boolean>;
}
