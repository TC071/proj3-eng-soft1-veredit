import { Pool } from 'pg';
import { ITokenRevocationList } from '../domain/ITokenRevocationList';

/** E-10: lista de bloqueio em identidade.revoked_tokens. */
export class PostgresTokenRevocationList implements ITokenRevocationList {
  constructor(private readonly pool: Pool) {}

  public async revoke(jti: string, userId: string, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO identidade.revoked_tokens (jti, user_id, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (jti) DO NOTHING`,
      [jti, userId, expiresAt]
    );
    // Limpeza oportunista: entradas de tokens que já expirariam de qualquer forma não servem mais
    await this.pool.query('DELETE FROM identidade.revoked_tokens WHERE expires_at < now()');
  }

  public async isRevoked(jti: string): Promise<boolean> {
    const res = await this.pool.query('SELECT 1 FROM identidade.revoked_tokens WHERE jti = $1', [jti]);
    return res.rowCount !== null && res.rowCount > 0;
  }
}
