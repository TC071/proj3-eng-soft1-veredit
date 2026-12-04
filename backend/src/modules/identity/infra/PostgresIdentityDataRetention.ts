import { Pool } from 'pg';

export interface RetentionResult {
  passwordResetTokens: number;
  emails: number;
  revokedTokens: number;
  sessionCutoffs: number;
}

/**
 * LGPD (minimização, D56): apaga do esquema identidade os dados pessoais que já cumpriram
 * a sua função. Roda de tempos em tempos (server.ts).
 *
 * - password_reset_tokens: links de redefinição criados há mais de `retentionDays`
 *   (levam junto o IP de quem pediu). O limite de 3 links por hora só olha a última hora.
 * - email_outbox: e-mails SENT ou FAILED parados há mais de `retentionDays` (ficam o
 *   destinatário e o histórico; o link já tinha saído na hora do envio). PENDING e SENDING
 *   nunca são apagados.
 * - revoked_tokens: tokens que já expiraram (com 5 min de folga, como no logout).
 * - session_cutoffs: cortes gravados há mais de `retentionDays`. Os tokens de acesso duram
 *   minutos (JWT_EXPIRES_IN), então um corte tão antigo não tem mais token para barrar.
 */
export class PostgresIdentityDataRetention {
  constructor(private readonly pool: Pool) {}

  public async purge(retentionDays: number): Promise<RetentionResult> {
    const days = [retentionDays];
    const tokens = await this.pool.query(
      `DELETE FROM identidade.password_reset_tokens
        WHERE created_at < now() - make_interval(days => $1)`,
      days
    );
    const emails = await this.pool.query(
      `DELETE FROM identidade.email_outbox
        WHERE status IN ('SENT', 'FAILED') AND updated_at < now() - make_interval(days => $1)`,
      days
    );
    const revoked = await this.pool.query(
      "DELETE FROM identidade.revoked_tokens WHERE expires_at < now() - interval '5 minutes'"
    );
    const cutoffs = await this.pool.query(
      `DELETE FROM identidade.session_cutoffs
        WHERE not_before < now() - make_interval(days => $1)`,
      days
    );
    return {
      passwordResetTokens: tokens.rowCount ?? 0,
      emails: emails.rowCount ?? 0,
      revokedTokens: revoked.rowCount ?? 0,
      sessionCutoffs: cutoffs.rowCount ?? 0,
    };
  }
}
