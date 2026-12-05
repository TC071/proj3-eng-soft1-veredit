import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresTokenRevocationList } from '../../src/modules/identity/infra/PostgresTokenRevocationList';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';
import { PostgresOrganizationRepository } from '../../src/modules/identity/infra/PostgresOrganizationRepository';

/** E-10: lista de bloqueio no PostgreSQL de verdade. Só roda com TEST_POSTGRES_DB (banco de teste migrado). */
const database = process.env.TEST_POSTGRES_DB;

/** Só a parte de revogação da conferência da sessão (o papel é testado à parte, E-03). */
async function isRevoked(
  list: PostgresTokenRevocationList,
  token: { jti: string; userId: string; sessionVersion: number }
): Promise<boolean> {
  return (await list.checkSession({ ...token, organizationId: 'sem-organizacao' })).revoked;
}

describe.skipIf(!database)('lista de bloqueio de tokens no PostgreSQL (integração)', () => {
  let pool: Pool;
  const userId = 'teste-integracao-revogacao';
  const otherAdminId = 'teste-integracao-revogacao-admin';
  const orgId = 'teste-integracao-revogacao-org';

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    // D57: só passa o token de um usuário que existe e com a versão de sessões atual
    await pool.query('DELETE FROM identidade.organizations WHERE id = $1', [orgId]);
    await pool.query('DELETE FROM identidade.users WHERE id = ANY($1)', [[userId, otherAdminId]]);
    await pool.query(
      `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
       VALUES ($1, 'Teste de Revogação', 'integracao.revogacao@exemplo.com', 'x', 'common', '39053344705')`,
      [userId]
    );
  });

  afterAll(async () => {
    await pool.query("DELETE FROM identidade.revoked_tokens WHERE user_id IN ($1, 'teste-usuario-apagado')", [userId]);
    await pool.query('DELETE FROM identidade.organizations WHERE id = $1', [orgId]);
    await pool.query('DELETE FROM identidade.users WHERE id = ANY($1)', [[userId, otherAdminId]]);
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

    expect(await isRevoked(list, { jti: jti, userId, sessionVersion: 0 })).toBe(false);
    expect(await list.revoke(jti, userId, expiresAt)).toBe(true);
    expect(await list.revoke(jti, userId, expiresAt)).toBe(false); // de novo: não é erro, e diz que já estava (D73)
    expect(await isRevoked(list, { jti: jti, userId, sessionVersion: 0 })).toBe(true);
    expect(await isRevoked(list, { jti: 'teste-expirado-ha-10-min', userId, sessionVersion: 0 })).toBe(false); // limpo
    expect(await isRevoked(list, { jti: 'teste-expirado-ha-1-min', userId, sessionVersion: 0 })).toBe(true); // dentro da folga
  });

  it('revoga token de um usuário que não existe mais (sem chave estrangeira), e o token dele não passa', async () => {
    const list = new PostgresTokenRevocationList(pool);
    const gone = 'teste-usuario-apagado';
    await expect(list.revoke('jti-de-usuario-apagado', gone, new Date(Date.now() + 60_000))).resolves.toBe(true);
    expect(await isRevoked(list, { jti: 'outro-jti', userId: gone, sessionVersion: 0 })).toBe(true);
  });

  it('a troca de senha sobe a versão das sessões: o token antigo é recusado e o novo passa (D57)', async () => {
    const list = new PostgresTokenRevocationList(pool);
    const users = new PostgresUserRepository(pool);
    const before = (await users.findById(userId))!.sessionVersion;
    expect(await isRevoked(list, { jti: 'jti-sessao-antiga', userId, sessionVersion: before })).toBe(false);

    await users.updatePassword(userId, 'novo-hash');
    const after = (await users.findById(userId))!.sessionVersion;
    expect(after).toBe(before + 1);
    expect(await isRevoked(list, { jti: 'jti-sessao-antiga', userId, sessionVersion: before })).toBe(true);
    expect(await isRevoked(list, { jti: 'jti-sessao-nova', userId, sessionVersion: after })).toBe(false);
  });

  it('devolve o papel atual na organização ativa, na mesma consulta: mudanças valem no pedido seguinte (E-03, D71)', async () => {
    const list = new PostgresTokenRevocationList(pool);
    const orgs = new PostgresOrganizationRepository(pool);
    const sessionVersion = (await new PostgresUserRepository(pool).findById(userId))!.sessionVersion;
    await pool.query(
      `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
       VALUES ($1, 'Outro Admin', 'integracao.revogacao.admin@exemplo.com', 'x', 'common', '10005543339')`,
      [otherAdminId]
    );
    await orgs.createWithAdmin({ id: orgId, name: 'Escritório', personal: false, createdBy: otherAdminId });
    const token = { jti: 'jti-papel', userId, sessionVersion, organizationId: orgId };

    expect(await list.checkSession(token)).toEqual({ revoked: false, organizationRole: null }); // ainda não é membro
    await orgs.addMember(orgId, userId, 'RECORDER', otherAdminId);
    expect(await list.checkSession(token)).toEqual({ revoked: false, organizationRole: 'RECORDER' });
    await orgs.changeRole(orgId, userId, 'VIEWER', otherAdminId);
    expect(await list.checkSession(token)).toEqual({ revoked: false, organizationRole: 'VIEWER' });
    await orgs.removeMember(orgId, userId, otherAdminId);
    expect(await list.checkSession(token)).toEqual({ revoked: false, organizationRole: null }); // não é 401 (D72)

    await list.revoke('jti-papel', userId, new Date(Date.now() + 60_000));
    expect((await list.checkSession(token)).revoked).toBe(true);
  });
});
