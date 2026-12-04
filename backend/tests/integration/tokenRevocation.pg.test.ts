import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresTokenRevocationList } from '../../src/modules/identity/infra/PostgresTokenRevocationList';

/** E-10: lista de bloqueio no PostgreSQL de verdade. Só roda com TEST_POSTGRES_DB (banco de teste migrado). */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('lista de bloqueio de tokens no PostgreSQL (integração)', () => {
  let pool: Pool;
  const userId = 'teste-integracao-revogacao';

  beforeAll(() => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
  });

  afterAll(async () => {
    await pool.query('DELETE FROM identidade.revoked_tokens WHERE user_id = $1', [userId]);
    await pool.end();
  });

  it('revoga uma vez só, consulta e apaga só as entradas expiradas há mais de 5 min', async () => {
    const list = new PostgresTokenRevocationList(pool);
    await pool.query('DELETE FROM identidade.revoked_tokens WHERE user_id = $1', [userId]);
    await pool.query(
      `INSERT INTO identidade.revoked_tokens (jti, user_id, expires_at) VALUES
         ('teste-expirado-ha-10-min', $1, now() - interval '10 minutes'),
         ('teste-expirado-ha-1-min', $1, now() - interval '1 minute')`,
      [userId]
    );
    const jti = '00000000-0000-4000-8000-000000000001';
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    expect(await list.isRevoked({ jti: jti, userId, issuedAt: new Date() })).toBe(false);
    await list.revoke(jti, userId, expiresAt);
    await list.revoke(jti, userId, expiresAt); // de novo: não é erro
    expect(await list.isRevoked({ jti: jti, userId, issuedAt: new Date() })).toBe(true);
    expect(await list.isRevoked({ jti: 'teste-expirado-ha-10-min', userId, issuedAt: new Date() })).toBe(false); // limpo
    expect(await list.isRevoked({ jti: 'teste-expirado-ha-1-min', userId, issuedAt: new Date() })).toBe(true); // dentro da folga
  });

  it('revoga token de um usuário que não existe mais (sem chave estrangeira)', async () => {
    const list = new PostgresTokenRevocationList(pool);
    await expect(list.revoke('jti-de-usuario-apagado', userId, new Date(Date.now() + 60_000))).resolves.toBeUndefined();
    expect(await list.isRevoked({ jti: 'jti-de-usuario-apagado', userId, issuedAt: new Date() })).toBe(true);
  });
});
