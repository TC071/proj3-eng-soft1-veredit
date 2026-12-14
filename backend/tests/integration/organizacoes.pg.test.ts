import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresOrganizationRepository } from '../../src/modules/identity/infra/PostgresOrganizationRepository';
import { Pool, PoolClient } from 'pg';
import {
  AlreadyMemberError,
  LastAdminError,
  NotOrganizationAdminError,
  OrganizationManageForbiddenError,
} from '../../src/modules/identity/domain/OrganizationErrors';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';
import { GetSessionUseCase } from '../../src/modules/identity/usecases/GetSessionUseCase';

const ANA = 'teste-e02-ana';
const BIA = 'teste-e02-bia';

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
    await repo.addMember(orgId, 'teste-e02-caio', 'VIEWER', ANA);
    await repo.addMember(orgId, 'teste-e02-bia', 'RECORDER', ANA);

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
      repo.addMember(orgId, 'teste-e02-bia', 'VIEWER', ANA),
      repo.addMember(orgId, 'teste-e02-bia', 'RECORDER', ANA),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AlreadyMemberError);
  });

  it('o banco não deixa sem administrador: rebaixar ou remover o último, com outros membros, vira LastAdminError', async () => {
    await repo.addMember(orgId, BIA, 'VIEWER', ANA);
    await expect(repo.changeRole(orgId, 'teste-e02-ana', 'VIEWER', ANA)).rejects.toBeInstanceOf(LastAdminError);
    await expect(repo.removeMember(orgId, 'teste-e02-ana', null)).rejects.toBeInstanceOf(LastAdminError);
    expect(await repo.findMembershipRole(orgId, 'teste-e02-ana')).toBe('ADMIN');
  });

  /**
   * Corrida determinística (D69): as duas transações rebaixam administradores diferentes, e as duas
   * conferem a regra (SET CONSTRAINTS IMMEDIATE) antes de qualquer uma terminar. Sem a trava da
   * organização no trigger, as duas veriam o outro administrador ainda ativo e passariam juntas.
   */
  it('dois administradores se rebaixando ao mesmo tempo: a segunda espera a primeira e é recusada', async () => {
    await repo.addMember(orgId, BIA, 'ADMIN', ANA);
    const first = await pool.connect();
    const second = await pool.connect();
    try {
      await first.query('BEGIN');
      await second.query('BEGIN');
      await first.query(`UPDATE identidade.memberships SET role = 'VIEWER' WHERE organization_id = $1 AND user_id = $2`, [orgId, ANA]);
      await second.query(`UPDATE identidade.memberships SET role = 'VIEWER' WHERE organization_id = $1 AND user_id = $2`, [orgId, BIA]);
      await first.query('SET CONSTRAINTS ALL IMMEDIATE'); // confere e trava a organização

      let secondDone = false;
      const secondCheck = second
        .query('SET CONSTRAINTS ALL IMMEDIATE')
        .then(() => 'passou', (err) => err)
        .finally(() => (secondDone = true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(secondDone).toBe(false); // esperando a trava da primeira

      await first.query('COMMIT');
      const outcome = await secondCheck;
      expect(outcome).toMatchObject({ code: '23000' });
      expect(String(outcome.where)).toContain('ensure_organization_has_admin');
    } finally {
      await second.query('ROLLBACK').catch(() => undefined);
      await first.query('ROLLBACK').catch(() => undefined);
      first.release();
      second.release();
    }
    expect(await repo.findMembershipRole(orgId, ANA)).toBe('VIEWER');
    expect(await repo.findMembershipRole(orgId, BIA)).toBe('ADMIN');
  });

  it('pelo repositório, o rebaixamento que deixaria sem administrador vira LastAdminError', async () => {
    await repo.addMember(orgId, BIA, 'ADMIN', ANA);
    await repo.changeRole(orgId, ANA, 'VIEWER', BIA);
    await expect(repo.changeRole(orgId, BIA, 'VIEWER', BIA)).rejects.toBeInstanceOf(LastAdminError);
  });

  it('a conferência de administrador vale na transação da alteração (rebaixado no meio do pedido)', async () => {
    await repo.addMember(orgId, BIA, 'ADMIN', ANA);
    await repo.changeRole(orgId, BIA, 'VIEWER', ANA); // a bia já passou pela conferência do caso de uso e é rebaixada
    await expect(repo.addMember(orgId, 'teste-e02-caio', 'ADMIN', BIA)).rejects.toBeInstanceOf(NotOrganizationAdminError);
    expect(await repo.findMembershipRole(orgId, 'teste-e02-caio')).toBeNull();
  });

  it('a alteração espera o rebaixamento em andamento de quem pede', async () => {
    await repo.addMember(orgId, BIA, 'ADMIN', ANA);
    const demotion: PoolClient = await pool.connect();
    try {
      await demotion.query('BEGIN');
      await demotion.query(`UPDATE identidade.memberships SET role = 'VIEWER' WHERE organization_id = $1 AND user_id = $2`, [orgId, BIA]);
      const add = repo.addMember(orgId, 'teste-e02-caio', 'VIEWER', BIA).then(() => 'passou', (err) => err);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await demotion.query('COMMIT');
      expect(await add).toBeInstanceOf(NotOrganizationAdminError);
    } finally {
      await demotion.query('ROLLBACK').catch(() => undefined);
      demotion.release();
    }
  });

  it('o último membro sai e a organização fica vazia; a pessoal nunca fica vazia', async () => {
    await repo.removeMember(orgId, ANA, null);
    expect(await repo.countMembers(orgId)).toBe(0);
    expect(await repo.findById(orgId)).not.toBeNull(); // a organização continua (registros e carteira guardados)

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO identidade.organizations (id, name, personal, created_by) VALUES ('teste-e02-pessoal', 'Ana', true, $1)`,
        [ANA]
      );
      await client.query(`INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ('teste-e02-pessoal', $1, 'ADMIN')`, [ANA]);
      await client.query('SET CONSTRAINTS ALL IMMEDIATE');
      // com as conferências já imediatas, o próprio DELETE é recusado
      await expect(
        client.query(`DELETE FROM identidade.memberships WHERE organization_id = 'teste-e02-pessoal'`)
      ).rejects.toMatchObject({ code: '23000' });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('troca de papel e remoção comuns', async () => {
    await repo.addMember(orgId, 'teste-e02-bia', 'VIEWER', ANA);
    await repo.changeRole(orgId, 'teste-e02-bia', 'ADMIN', ANA);
    expect((await repo.findMember(orgId, 'teste-e02-bia'))?.role).toBe('ADMIN');
    await repo.removeMember(orgId, 'teste-e02-bia', null);
    expect(await repo.findMember(orgId, 'teste-e02-bia')).toBeNull();
  });

  it('renomear (D107): o nome muda na lista e na sessão; quem não é administrador é recusado na transação', async () => {
    await repo.addMember(orgId, 'teste-e02-bia', 'RECORDER', ANA);

    await repo.rename(orgId, 'Escritório Central', ANA);
    expect((await repo.listForUser(BIA)).find((o) => o.id === orgId)?.name).toBe('Escritório Central');
    const session = await new GetSessionUseCase(new PostgresUserRepository(pool), repo).execute({
      userId: BIA,
      organizationId: orgId,
      organizationRole: 'RECORDER',
    } as any);
    expect(session.activeOrganization).toMatchObject({ id: orgId, name: 'Escritório Central' });
    expect(session.organizations.find((o) => o.id === orgId)?.name).toBe('Escritório Central');

    await expect(repo.rename(orgId, 'Outro', BIA)).rejects.toBeInstanceOf(OrganizationManageForbiddenError);
    // A pessoal é recusada antes, no caso de uso (testes unitários); o SQL repete a regra
    // (WHERE NOT personal). Não se cria uma pessoal aqui: ela só sai junto com o usuário (D63).
    expect((await repo.findById(orgId))?.name).toBe('Escritório Central');
  });
});
