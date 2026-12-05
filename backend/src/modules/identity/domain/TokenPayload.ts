import { OrganizationRole } from './Organization';

/**
 * Dados carregados no JWT (ADR 2 e ADR 5).
 */
export interface TokenPayload {
  userId: string;
  email: string;
  /** Tipo de conta (lawyer ou common). Não confundir com o papel na organização */
  accountType: string;
  /** D57: versão das sessões do usuário no momento do login */
  sessionVersion: number;
  /** E-03 (D71): organização ativa da sessão. O papel NÃO vai no token: é lido do banco a cada pedido */
  organizationId: string;
}

/**
 * Token já validado: os dados acima mais o identificador único (jti) e a expiração,
 * usados pelo logout para colocar o token na lista de bloqueio (E-10, REQ 04).
 */
export interface VerifiedToken extends TokenPayload {
  jti: string;
  expiresAt: Date;
}

/**
 * Quem fez o pedido, depois da conferência da sessão no banco (authMiddleware).
 * organizationRole é o papel ATUAL na organização ativa (D71); null se a pessoa não é mais
 * membro dela (D72): o token continua valendo para trocar de organização e sair.
 */
export interface AuthenticatedUser extends VerifiedToken {
  organizationRole: OrganizationRole | null;
}
