import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresTokenRevocationList } from '../../src/modules/identity/infra/PostgresTokenRevocationList';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';

/** E-10: lista de bloqueio no PostgreSQL de verdade. Só roda com TEST_POSTGRES_DB (banco de teste migrado). */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('lista de bloqueio de tokens no PostgreSQL (integração)', () => {
  let pool: Pool;
  const userId = 'teste-integracao-revogacao';

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    // D57: só passa o token de um usuário que existe e com a versão de sessões atual
    await pool.query('DELETE FROM identidade.users WHERE id = $1', [userId]);
    await pool.query(
      `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
       VALUES ($1, 'Teste de Revogação', 'integracao.revogacao@exemplo.com', 'x', 'common', '39053344705')`,
      [userId]
    );
  });

  afterAll(async () => {
    await pool.query("DELETE FROM identidade.revoked_tokens WHERE user_id IN ($1, 'teste-usuario-apagado')", [userId]);
    await pool.query('DELETE FROM identidade.users WHERE id = $1', [userId]);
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

    expect(await list.isRevoked({ jti: jti, userId, sessionVersion: 0 })).toBe(false);
    await list.revoke(jti, userId, expiresAt);
    await list.revoke(jti, userId, expiresAt); // de novo: não é erro
    expect(await list.isRevoked({ jti: jti, userId, sessionVersion: 0 })).toBe(true);
    expect(await list.isRevoked({ jti: 'teste-expirado-ha-10-min', userId, sessionVersion: 0 })).toBe(false); // limpo
    expect(await list.isRevoked({ jti: 'teste-expirado-ha-1-min', userId, sessionVersion: 0 })).toBe(true); // dentro da folga
  });

  it('revoga token de um usuário que não existe mais (sem chave estrangeira), e o token dele não passa', async () => {
    const list = new PostgresTokenRevocationList(pool);
    const gone = 'teste-usuario-apagado';
    await expect(list.revoke('jti-de-usuario-apagado', gone, new Date(Date.now() + 60_000))).resolves.toBeUndefined();
    expect(await list.isRevoked({ jti: 'outro-jti', userId: gone, sessionVersion: 0 })).toBe(true);
  });

  it('a troca de senha sobe a versão das sessões: o token antigo é recusado e o novo passa (D57)', async () => {
    const list = new PostgresTokenRevocationList(pool);
    const users = new PostgresUserRepository(pool);
    const before = (await users.findById(userId))!.sessionVersion;
    expect(await list.isRevoked({ jti: 'jti-sessao-antiga', userId, sessionVersion: before })).toBe(false);

    await users.updatePassword(userId, 'novo-hash');
    const after = (await users.findById(userId))!.sessionVersion;
    expect(after).toBe(before + 1);
    expect(await list.isRevoked({ jti: 'jti-sessao-antiga', userId, sessionVersion: before })).toBe(true);
    expect(await list.isRevoked({ jti: 'jti-sessao-nova', userId, sessionVersion: after })).toBe(false);
  });
});
