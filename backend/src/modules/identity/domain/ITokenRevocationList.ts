import { OrganizationRole } from './Organization';
import { VerifiedToken } from './TokenPayload';

/** Resultado da conferência da sessão a cada pedido. */
export interface SessionCheck {
  /** Revogado pelo jti (logout, troca de organização), de uma versão de sessões antiga, ou usuário apagado. */
  revoked: boolean;
  /** Papel atual na organização ativa do token, ou null se não é mais membro (D71, D72). */
  organizationRole: OrganizationRole | null;
}

/**
 * E-10 (REQ 04, C03): lista de bloqueio dos tokens de acesso, e conferência da sessão.
 * Um token revogado continua com assinatura válida, mas o validador (C17) o recusa:
 * - pelo jti, quando o usuário sai (logout) ou troca de organização (D73);
 * - pela versão das sessões, quando o usuário redefine a senha (D57): o token leva a versão
 *   lida no login, e ela deixa de ser a atual.
 * E-03 (D71): a mesma conferência devolve o papel atual na organização ativa.
 *
 * Princípio D: o middleware e os casos de uso não sabem onde a lista fica
 * (Postgres no piloto; Redis quando o C18 chegar, como prevê a arquitetura).
 */
export interface ITokenRevocationList {
  /**
   * Revoga o token até `expiresAt`. Revogar de novo o mesmo token não é erro.
   * Devolve true se ESTA chamada revogou, e false se o token já estava revogado: a troca de
   * organização usa isso para que só um pedido consuma o token (D73).
   */
  revoke(jti: string, userId: string, expiresAt: Date): Promise<boolean>;
  /** Uma consulta só por pedido: o token ainda vale? E qual o papel atual na organização ativa? */
  checkSession(
    token: Pick<VerifiedToken, 'jti' | 'userId' | 'sessionVersion' | 'organizationId'>
  ): Promise<SessionCheck>;
}
