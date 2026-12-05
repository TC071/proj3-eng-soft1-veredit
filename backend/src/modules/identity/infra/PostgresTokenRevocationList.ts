import { Pool } from 'pg';
import { ITokenRevocationList, SessionCheck } from '../domain/ITokenRevocationList';
import { VerifiedToken } from '../domain/TokenPayload';

/** E-10 e D57: lista de bloqueio em identidade.revoked_tokens e versão das sessões em identidade.users. */
export class PostgresTokenRevocationList implements ITokenRevocationList {
  constructor(private readonly pool: Pool) {}

  public async revoke(jti: string, userId: string, expiresAt: Date): Promise<boolean> {
    // Atômico: entre dois pedidos com o mesmo jti, só um insere (e recebe true)
    const inserted = await this.pool.query(
      `INSERT INTO identidade.revoked_tokens (jti, user_id, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (jti) DO NOTHING
       RETURNING jti`,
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
    return inserted.rowCount === 1;
  }

  /** Uma consulta só por requisição, as três partes por chave primária. */
  public async checkSession(
    token: Pick<VerifiedToken, 'jti' | 'userId' | 'sessionVersion' | 'organizationId'>
  ): Promise<SessionCheck> {
    // E-03 (D71): o papel atual vem na mesma consulta, por chave primária de memberships
    const res = await this.pool.query(
      `SELECT EXISTS (SELECT 1 FROM identidade.revoked_tokens WHERE jti = $1)
           OR NOT EXISTS (SELECT 1 FROM identidade.users WHERE id = $2 AND session_version = $3)
           AS revoked,
              (SELECT role FROM identidade.memberships WHERE organization_id = $4 AND user_id = $2)
           AS organization_role`,
      [token.jti, token.userId, token.sessionVersion, token.organizationId]
    );
    const row = res.rows[0];
    return { revoked: row.revoked === true, organizationRole: row.organization_role ?? null };
  }
}
