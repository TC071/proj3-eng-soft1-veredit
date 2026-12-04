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
    // Limpeza oportunista das entradas de tokens já expirados. A folga de 5 min cobre diferença
    // entre o relógio do banco e o do Node (que confere o exp do JWT). Uma falha aqui não
    // desfaz a revogação, que já foi gravada: só vai para o log.
    try {
      await this.pool.query(
        "DELETE FROM identidade.revoked_tokens WHERE expires_at < now() - interval '5 minutes'"
      );
    } catch (err: any) {
      console.error('Erro ao limpar a lista de bloqueio de tokens:', err?.message ?? err);
    }
  }

  public async isRevoked(jti: string): Promise<boolean> {
    const res = await this.pool.query('SELECT 1 FROM identidade.revoked_tokens WHERE jti = $1', [jti]);
    return res.rowCount !== null && res.rowCount > 0;
  }
}
