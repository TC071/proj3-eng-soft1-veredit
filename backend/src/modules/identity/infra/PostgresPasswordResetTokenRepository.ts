import { Pool } from 'pg';
import {
  IPasswordResetTokenRepository,
  NewPasswordResetToken,
} from '../domain/IPasswordResetTokenRepository';

/** C04: tokens de redefinição de senha em identidade.password_reset_tokens. */
export class PostgresPasswordResetTokenRepository implements IPasswordResetTokenRepository {
  constructor(private readonly pool: Pool) {}

  public async issue(token: NewPasswordResetToken, maxPerHour: number): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Trava por usuário até o fim da transação: pedidos simultâneos do mesmo e-mail esperam
      // um pelo outro, e cada um vê a contagem e a invalidação do anterior (S6, S7)
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtext('identidade.password_reset_tokens'), hashtext($1))`,
        [token.userId]
      );

      const recent = await client.query(
        `SELECT count(*)::integer AS total
           FROM identidade.password_reset_tokens
          WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
        [token.userId]
      );
      if (recent.rows[0].total >= maxPerHour) {
        await client.query('COMMIT');
        return false;
      }

      await client.query(
        `UPDATE identidade.password_reset_tokens
            SET used_at = now()
          WHERE user_id = $1 AND used_at IS NULL`,
        [token.userId]
      );
      await client.query(
        `INSERT INTO identidade.password_reset_tokens (id, user_id, token_hash, expires_at, requested_ip)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4::integer), $5)`,
        [token.id, token.userId, token.tokenHash, token.ttlMinutes, token.requestedIp ?? null]
      );

      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  public async consume(tokenHash: string): Promise<string | null> {
    // Um único UPDATE: o Postgres bloqueia a linha, e um segundo pedido simultâneo com o
    // mesmo token já encontra used_at preenchido e não altera nada (S5)
    const res = await this.pool.query(
      `UPDATE identidade.password_reset_tokens
          SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [tokenHash]
    );
    return res.rows[0]?.user_id ?? null;
  }

  public async invalidateAllForUser(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE identidade.password_reset_tokens
          SET used_at = now()
        WHERE user_id = $1 AND used_at IS NULL`,
      [userId]
    );
  }
}
