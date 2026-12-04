/**
 * Dados carregados no JWT (ADR 2 e ADR 5).
 */
export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

/**
 * Token já validado: os dados acima mais o identificador único (jti) e a expiração,
 * usados pelo logout para colocar o token na lista de bloqueio (E-10, REQ 04).
 */
export interface VerifiedToken extends TokenPayload {
  jti: string;
  expiresAt: Date;
}
