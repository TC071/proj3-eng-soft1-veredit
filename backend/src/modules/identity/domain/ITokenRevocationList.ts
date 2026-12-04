import { VerifiedToken } from './TokenPayload';

/**
 * E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso.
 * Um token revogado continua com assinatura válida, mas o validador (C17) o recusa:
 * - pelo jti, quando o usuário sai (logout);
 * - pela versão das sessões, quando o usuário redefine a senha (D57): o token leva a versão
 *   lida no login, e ela deixa de ser a atual.
 *
 * Princípio D: o middleware e os casos de uso não sabem onde a lista fica
 * (Postgres no piloto; Redis quando o C18 chegar, como prevê a arquitetura).
 */
export interface ITokenRevocationList {
  /** Revoga o token até `expiresAt`. Revogar de novo o mesmo token não é erro. */
  revoke(jti: string, userId: string, expiresAt: Date): Promise<void>;
  /** O token foi revogado pelo jti, é de uma versão de sessões antiga ou o usuário não existe mais? */
  isRevoked(token: Pick<VerifiedToken, 'jti' | 'userId' | 'sessionVersion'>): Promise<boolean>;
}
