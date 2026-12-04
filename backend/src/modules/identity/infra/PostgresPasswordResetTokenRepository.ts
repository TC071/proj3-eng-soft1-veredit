import { Pool } from 'pg';
import {
  IPasswordResetTokenRepository,
  NewPasswordResetToken,
} from '../domain/IPasswordResetTokenRepository';

/** C04: tokens de redefinição de senha em identidade.password_reset_tokens. */
export class PostgresPasswordResetTokenRepository implements IPasswordResetTokenRepository {
  constructor(private readonly pool: Pool) {}

  public async create(token: NewPasswordResetToken): Promise<void> {
    await this.pool.query(
      `INSERT INTO identidade.password_reset_tokens (id, user_id, token_hash, expires_at, requested_ip)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4::integer), $5)`,
      [token.id, token.userId, token.tokenHash, token.ttlMinutes, token.requestedIp ?? null]
    );
  }

  public async countRecentByUser(userId: string, windowMinutes: number): Promise<number> {
    const res = await this.pool.query(
      `SELECT count(*)::integer AS total
         FROM identidade.password_reset_tokens
        WHERE user_id = $1 AND created_at > now() - make_interval(mins => $2::integer)`,
      [userId, windowMinutes]
    );
    return res.rows[0].total;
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
