/**
 * Dados carregados no JWT (ADR 2 e ADR 5).
 */
export interface TokenPayload {
  userId: string;
  email: string;
  /** Tipo de conta (lawyer ou common). O papel na organização entra no E-03 */
  accountType: string;
  /** D57: versão das sessões do usuário no momento do login */
  sessionVersion: number;
}

/**
 * Token já validado: os dados acima mais o identificador único (jti) e a expiração,
 * usados pelo logout para colocar o token na lista de bloqueio (E-10, REQ 04).
 */
export interface VerifiedToken extends TokenPayload {
  jti: string;
  expiresAt: Date;
}
