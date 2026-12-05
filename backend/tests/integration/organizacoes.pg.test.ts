import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresOrganizationRepository } from '../../src/modules/identity/infra/PostgresOrganizationRepository';
import { AlreadyMemberError, LastAdminError } from '../../src/modules/identity/domain/OrganizationErrors';

/**
 * E-02: repositório de organizações no PostgreSQL de verdade, incluindo os pedidos simultâneos
 * que só o banco segura (D69). Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('organizações e membros no PostgreSQL (integração, E-02)', () => {
  let pool: Pool;
  let repo: PostgresOrganizationRepository;
  const users = ['teste-e02-ana', 'teste-e02-bia', 'teste-e02-caio'];
  // CPFs só deste arquivo, para não colidir com os outros testes de integração em paralelo
  const cpfs = ['10003167690', '10003959520', '10004751400'];
  const orgId = 'teste-e02-org';

  async function cleanup() {
    await pool.query('DELETE FROM identidade.organizations WHERE created_by = ANY($1)', [users]);
    await pool.query('DELETE FROM identidade.users WHERE id = ANY($1)', [users]);
  }

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    repo = new PostgresOrganizationRepository(pool);
    await cleanup();
    for (const [i, id] of users.entries()) {
      await pool.query(
        `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
         VALUES ($1, $2, $3, 'x', 'common', $4)`,
        [id, ['Ana', 'Bia', 'Caio'][i], `${id}@exemplo.com`, cpfs[i]]
      );
    }
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM identidade.organizations WHERE id = $1', [orgId]);
    await repo.createWithAdmin({ id: orgId, name: 'Escritório', personal: false, createdBy: 'teste-e02-ana' });
  });

  it('cria com o administrador, lista as minhas e os membros', async () => {
    await repo.addMember(orgId, 'teste-e02-caio', 'VIEWER');
    await repo.addMember(orgId, 'teste-e02-bia', 'RECORDER');

    expect(await repo.findById(orgId)).toEqual({ id: orgId, name: 'Escritório', personal: false, createdBy: 'teste-e02-ana' });
    expect(await repo.listForUser('teste-e02-bia')).toEqual([
      { id: orgId, name: 'Escritório', personal: false, role: 'RECORDER', memberCount: 3 },
    ]);
    const members = await repo.listMembers(orgId);
    expect(members.map((m) => [m.name, m.role])).toEqual([
      ['Ana', 'ADMIN'],
      ['Bia', 'RECORDER'],
      ['Caio', 'VIEWER'],
    ]);
    expect(members[0]).toMatchObject({ userId: 'teste-e02-ana', email: 'teste-e02-ana@exemplo.com' });
    expect(members[0].since).toBeInstanceOf(Date);
    expect(await repo.countAdmins(orgId)).toBe(1);
  });

  it('membro repetido vira AlreadyMemberError, também em dois pedidos simultâneos', async () => {
    const results = await Promise.allSettled([
      repo.addMember(orgId, 'teste-e02-bia', 'VIEWER'),
      repo.addMember(orgId, 'teste-e02-bia', 'RECORDER'),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AlreadyMemberError);
  });

  it('o banco não deixa sem administrador: rebaixar ou remover o último vira LastAdminError', async () => {
    await expect(repo.changeRole(orgId, 'teste-e02-ana', 'VIEWER')).rejects.toBeInstanceOf(LastAdminError);
    await expect(repo.removeMember(orgId, 'teste-e02-ana')).rejects.toBeInstanceOf(LastAdminError);
    expect(await repo.findMembershipRole(orgId, 'teste-e02-ana')).toBe('ADMIN');
  });

  it('dois administradores se rebaixando ao mesmo tempo: um passa, o outro recebe LastAdminError (D69)', async () => {
    await repo.addMember(orgId, 'teste-e02-bia', 'ADMIN');
    const results = await Promise.allSettled([
      repo.changeRole(orgId, 'teste-e02-ana', 'VIEWER'),
      repo.changeRole(orgId, 'teste-e02-bia', 'VIEWER'),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(LastAdminError);
    expect(await repo.countAdmins(orgId)).toBe(1);
  });

  it('dois administradores se removendo ao mesmo tempo: sobra um', async () => {
    await repo.addMember(orgId, 'teste-e02-bia', 'ADMIN');
    const results = await Promise.allSettled([
      repo.removeMember(orgId, 'teste-e02-ana'),
      repo.removeMember(orgId, 'teste-e02-bia'),
    ]);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await repo.countAdmins(orgId)).toBe(1);
  });

  it('troca de papel e remoção comuns', async () => {
    await repo.addMember(orgId, 'teste-e02-bia', 'VIEWER');
    await repo.changeRole(orgId, 'teste-e02-bia', 'ADMIN');
    expect((await repo.findMember(orgId, 'teste-e02-bia'))?.role).toBe('ADMIN');
    await repo.removeMember(orgId, 'teste-e02-bia');
    expect(await repo.findMember(orgId, 'teste-e02-bia')).toBeNull();
  });
});
