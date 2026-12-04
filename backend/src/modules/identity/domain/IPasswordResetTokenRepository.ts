export interface NewPasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  /** Validade do link, contada a partir de agora pelo relógio do banco */
  ttlMinutes: number;
  requestedIp?: string;
}

/**
 * C04 (REQ 02): persistência dos tokens de redefinição de senha (identidade.password_reset_tokens).
 * Só o hash do token é guardado (S3).
 */
export interface IPasswordResetTokenRepository {
  create(token: NewPasswordResetToken): Promise<void>;
  /** Quantos links o usuário pediu nos últimos `windowMinutes` minutos (limite por e-mail, S7). */
  countRecentByUser(userId: string, windowMinutes: number): Promise<number>;
  /**
   * Usa o token, se ele existir, não tiver sido usado e não tiver expirado, e devolve o
   * id do usuário. Atômico: com dois pedidos simultâneos, só um recebe o usuário (S5).
   */
  consume(tokenHash: string): Promise<string | null>;
  /** Invalida todos os tokens ainda válidos do usuário (S6). */
  invalidateAllForUser(userId: string): Promise<void>;
}
