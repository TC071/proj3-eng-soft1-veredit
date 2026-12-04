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
  /**
   * Emite um link novo, se o usuário ainda não pediu `maxPerHour` links na última hora (S7):
   * invalida os links anteriores (S6) e grava o novo. Devolve false, sem gravar nada, quando o
   * limite já foi atingido.
   *
   * Tudo acontece de forma atômica e serializada por usuário: pedidos simultâneos do mesmo
   * e-mail não furam o limite nem deixam dois links válidos ao mesmo tempo.
   */
  issue(token: NewPasswordResetToken, maxPerHour: number): Promise<boolean>;
  /**
   * Usa o token, se ele existir, não tiver sido usado e não tiver expirado, e devolve o
   * id do usuário. Atômico: com dois pedidos simultâneos, só um recebe o usuário (S5).
   */
  consume(tokenHash: string): Promise<string | null>;
  /** Invalida todos os tokens ainda válidos do usuário (S6). */
  invalidateAllForUser(userId: string): Promise<void>;
}
