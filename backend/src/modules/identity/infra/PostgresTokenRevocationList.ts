import { Pool } from 'pg';
import { ITokenRevocationList } from '../domain/ITokenRevocationList';
import { VerifiedToken } from '../domain/TokenPayload';

/** E-10 e D48: lista de bloqueio em identidade.revoked_tokens e identidade.session_cutoffs. */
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

  /** D48: grava (ou avança) o corte em identidade.session_cutoffs. */
  public async revokeAllForUser(userId: string, issuedUpTo: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO identidade.session_cutoffs (user_id, not_before)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE
         SET not_before = GREATEST(identidade.session_cutoffs.not_before, EXCLUDED.not_before)`,
      [userId, issuedUpTo]
    );
  }

  /** Uma consulta só por requisição, as duas por chave primária. */
  public async isRevoked(token: Pick<VerifiedToken, 'jti' | 'userId' | 'issuedAt'>): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT EXISTS (SELECT 1 FROM identidade.revoked_tokens WHERE jti = $1)
           OR EXISTS (SELECT 1 FROM identidade.session_cutoffs WHERE user_id = $2 AND not_before >= $3)
           AS revoked`,
      [token.jti, token.userId, token.issuedAt]
    );
    return res.rows[0].revoked === true;
  }
}
