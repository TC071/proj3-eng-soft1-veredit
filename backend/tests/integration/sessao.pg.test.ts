import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';
import { PostgresOrganizationRepository } from '../../src/modules/identity/infra/PostgresOrganizationRepository';
import { PostgresTokenRevocationList } from '../../src/modules/identity/infra/PostgresTokenRevocationList';
import { SessionIssuer } from '../../src/modules/identity/usecases/SessionIssuer';
import { SwitchOrganizationUseCase } from '../../src/modules/identity/usecases/SwitchOrganizationUseCase';
import { User } from '../../src/modules/identity/domain/User';
import { VerifiedToken } from '../../src/modules/identity/domain/TokenPayload';
import { SessionEndedError } from '../../src/modules/identity/domain/OrganizationErrors';

/**
 * E-03 (D73): troca de organização no PostgreSQL de verdade. Pedidos simultâneos com o mesmo
 * token não multiplicam tokens, e um logout ao mesmo tempo não deixa a troca passar depois.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('troca de organização no PostgreSQL (integração, E-03)', () => {
  let pool: Pool;
  let switchOrganization: SwitchOrganizationUseCase;
  let revocation: PostgresTokenRevocationList;
  let issued = 0;
  const userId = 'teste-e03-sessao';
  const personalOrg = 'teste-e03-pessoal';

  const token = (jti: string): VerifiedToken => ({
    userId,
    email: 'teste.e03.sessao@exemplo.com',
    accountType: 'common',
    sessionVersion: 0,
    organizationId: personalOrg,
    jti,
    expiresAt: new Date(Date.now() + 10 * 60_000),
  });

  async function cleanup() {
    await pool.query('DELETE FROM identidade.revoked_tokens WHERE user_id = $1', [userId]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM identidade.users WHERE id = $1', [userId]);
      await client.query('DELETE FROM identidade.organizations WHERE created_by = $1', [userId]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    await cleanup();
    const users = new PostgresUserRepository(pool);
    await users.saveWithPersonalOrganization(
      new User({ id: userId, name: 'Sessão', email: 'teste.e03.sessao@exemplo.com', passwordHash: 'x', accountType: 'common', cpf: '10006335004' }),
      { id: personalOrg, name: 'Sessão', personal: true, createdBy: userId }
    );
    const orgs = new PostgresOrganizationRepository(pool);
    revocation = new PostgresTokenRevocationList(pool);
    const issuer = new SessionIssuer(orgs, { generateToken: () => `token-${++issued}` });
    switchOrganization = new SwitchOrganizationUseCase(users, orgs, revocation, issuer);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('cinco trocas simultâneas com o mesmo token: só uma emite token novo', async () => {
    const before = issued;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => switchOrganization.execute(token('jti-paralelo'), personalOrg))
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const ended = results.filter((r) => r.status === 'rejected' && r.reason instanceof SessionEndedError);
    expect(ok).toHaveLength(1);
    expect(ended).toHaveLength(4);
    expect(issued - before).toBe(1);
  });

  it('troca e logout ao mesmo tempo: no máximo um dos dois consome o token', async () => {
    const current = token('jti-logout');
    const [switched, loggedOut] = await Promise.allSettled([
      switchOrganization.execute(current, personalOrg),
      revocation.revoke(current.jti, current.userId, current.expiresAt), // o que o logout faz
    ]);
    const switchWon = switched.status === 'fulfilled';
    const logoutWon = loggedOut.status === 'fulfilled' && loggedOut.value === true;
    expect(switchWon !== logoutWon).toBe(true); // exatamente um
    if (!switchWon) expect((switched as PromiseRejectedResult).reason).toBeInstanceOf(SessionEndedError);
  });

  it('depois do logout, a troca recebe "sessão encerrada"', async () => {
    const current = token('jti-depois-do-logout');
    await revocation.revoke(current.jti, current.userId, current.expiresAt);
    await expect(switchOrganization.execute(current, personalOrg)).rejects.toBeInstanceOf(SessionEndedError);
  });
});
