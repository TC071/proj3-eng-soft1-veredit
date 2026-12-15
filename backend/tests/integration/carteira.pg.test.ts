import { AddressInfo } from 'net';
import { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresWalletRepository } from '../../src/modules/credits/infra/PostgresWalletRepository';
import {
  CaptureAlreadyReservedError,
  CreditValidationError,
  InsufficientCreditsError,
  ReservationNotOpenError,
} from '../../src/modules/credits/domain/CreditErrors';

/**
 * E-06 (C09, D64, D84 a D90): carteira de créditos no PostgreSQL de verdade e pela API.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

const id = (n: string) => `e0600000-0000-4000-8000-${n.padStart(12, '0')}`;

function connect(db: string) {
  return new Pool({
    host: process.env.POSTGRES_HOST || 'localhost',
    port: Number(process.env.POSTGRES_PORT || 5432),
    database: db,
    user: process.env.POSTGRES_USER || 'veridit_user',
    password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
  });
}

/** O extrato é imutável (E-01): para limpar os dados do teste, as regras ficam desligadas só nesta transação. */
async function removeWallets(pool: Pool, organizationIds: string[]) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = ANY($1))',
      [organizationIds]
    );
    await client.query('DELETE FROM creditos.wallets WHERE organization_id = ANY($1)', [organizationIds]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

describe.skipIf(!database)('carteira de créditos no PostgreSQL (integração, E-06)', () => {
  let pool: Pool;
  let wallets: PostgresWalletRepository;
  const orgs = Array.from({ length: 30 }, (_, i) => id(`7${String(i).padStart(2, "0")}`));
  let next = 0;
  /** Uma organização nova por teste: cada um começa sem carteira. */
  const freshOrg = () => orgs[next++];
  const author = id('a');

  async function sumOfLedger(organizationId: string): Promise<number> {
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(e.amount), 0)::int AS total FROM creditos.ledger_entries e
         JOIN creditos.wallets w ON w.id = e.wallet_id WHERE w.organization_id = $1`,
      [organizationId]
    );
    return rows[0].total;
  }

  beforeAll(async () => {
    pool = connect(database!);
    await removeWallets(pool, orgs);
    wallets = new PostgresWalletRepository(pool);
  });

  afterAll(async () => {
    await removeWallets(pool, orgs);
    await pool.end();
  });

  it('sem carteira: saldo 0 e extrato vazio, e consultar não cria a carteira (D87)', async () => {
    const org = freshOrg();
    expect(await wallets.getBalance(org)).toBe(0);
    expect((await wallets.listEntries(org, { limit: 50 })).entries).toEqual([]);
    const { rowCount } = await pool.query('SELECT 1 FROM creditos.wallets WHERE organization_id = $1', [org]);
    expect(rowCount).toBe(0);
  });

  it('dez concessões simultâneas, na carteira que ainda não existia: uma carteira, saldo 10, igual à soma do extrato', async () => {
    const org = freshOrg();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => wallets.grant(org, 1, author, `Concessão ${i}`)));
    // Com a carteira bloqueada (FOR UPDATE), cada concessão vê o saldo da anterior: os saldos devolvidos são 1 a 10
    expect(results.map((r) => r.balance).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await wallets.getBalance(org)).toBe(10);
    expect(await sumOfLedger(org)).toBe(10);
    const { rowCount } = await pool.query('SELECT 1 FROM creditos.wallets WHERE organization_id = $1', [org]);
    expect(rowCount).toBe(1);
  });

  it('a concessão devolve o lançamento e o saldo novo', async () => {
    const org = freshOrg();
    await wallets.grant(org, 3, author, 'Primeira');
    const result = await wallets.grant(org, 4, author, 'Segunda');
    expect(result.balance).toBe(7);
    expect(result.entry).toMatchObject({ type: 'GRANT', amount: 4, authorId: author, note: 'Segunda', recordId: null });
  });

  it('sem carteira, reservar é saldo insuficiente, e a carteira não é criada', async () => {
    const org = freshOrg();
    const err = await wallets.reserve(org, 'reg-1', 1, author).catch((e) => e);
    expect(err).toBeInstanceOf(InsufficientCreditsError);
    expect(err.message).toContain('a organização tem 0');
    const { rowCount } = await pool.query('SELECT 1 FROM creditos.wallets WHERE organization_id = $1', [org]);
    expect(rowCount).toBe(0);
  });

  it('saldo 1 e cinco reservas simultâneas de registros diferentes: só uma passa, e o saldo nunca fica negativo (D88)', async () => {
    const org = freshOrg();
    await wallets.grant(org, 1, author, 'Um crédito');
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => wallets.reserve(org, `reg-paralelo-${i}`, 1, author))
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(refused.every((r) => r.reason instanceof InsufficientCreditsError)).toBe(true);
    expect(await wallets.getBalance(org)).toBe(0);
    expect(await sumOfLedger(org)).toBe(0);
  });

  it('ciclo da captura: reserva, estorno, nova tentativa, confirmação; e as recusas de cada passo (D64)', async () => {
    const org = freshOrg();
    await wallets.grant(org, 5, author, 'Saldo inicial');

    const first = await wallets.reserve(org, 'reg-ciclo', 1, author);
    expect(first).toMatchObject({ type: 'RESERVE', amount: -1, recordId: 'reg-ciclo' });
    expect(await wallets.getBalance(org)).toBe(4);
    // Uma reserva aberta por registro
    await expect(wallets.reserve(org, 'reg-ciclo', 1, author)).rejects.toBeInstanceOf(CaptureAlreadyReservedError);

    // A captura falhou: o estorno devolve exatamente o reservado (ADR 3)
    const refund = await wallets.refund(org, first.id, author);
    expect(refund).toMatchObject({ type: 'REFUND', amount: 1, reservationId: first.id, recordId: 'reg-ciclo' });
    expect(await wallets.getBalance(org)).toBe(5);
    await expect(wallets.refund(org, first.id, author)).rejects.toBeInstanceOf(ReservationNotOpenError);
    await expect(wallets.confirm(org, first.id, author)).rejects.toBeInstanceOf(ReservationNotOpenError);

    // Nova tentativa: nova reserva, que é confirmada
    const second = await wallets.reserve(org, 'reg-ciclo', 1, author);
    const confirm = await wallets.confirm(org, second.id, author);
    expect(confirm).toMatchObject({ type: 'CONFIRM', amount: 0, reservationId: second.id });
    expect(await wallets.getBalance(org)).toBe(4);
    await expect(wallets.refund(org, second.id, author)).rejects.toBeInstanceOf(ReservationNotOpenError);
    // Captura já cobrada: não reserva de novo
    await expect(wallets.reserve(org, 'reg-ciclo', 1, author)).rejects.toBeInstanceOf(CaptureAlreadyReservedError);
    expect(await sumOfLedger(org)).toBe(4);
  });

  it('confirmação e estorno da mesma reserva ao mesmo tempo: só um vale', async () => {
    const org = freshOrg();
    await wallets.grant(org, 1, author, 'Um crédito');
    const reservation = await wallets.reserve(org, 'reg-corrida', 1, author);
    const results = await Promise.allSettled([
      wallets.confirm(org, reservation.id, author),
      wallets.refund(org, reservation.id, author),
      wallets.confirm(org, reservation.id, author),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      results.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason instanceof ReservationNotOpenError)
    ).toBe(true);
    expect(await wallets.getBalance(org)).toBe(await sumOfLedger(org));
  });

  it('a reserva de uma organização não é concluída pela carteira de outra', async () => {
    const orgA = freshOrg();
    const orgB = freshOrg();
    await wallets.grant(orgA, 1, author, 'A');
    await wallets.grant(orgB, 1, author, 'B');
    const reservation = await wallets.reserve(orgA, 'reg-a', 1, author);
    await expect(wallets.refund(orgB, reservation.id, author)).rejects.toBeInstanceOf(ReservationNotOpenError);
    await expect(wallets.confirm(orgB, reservation.id, author)).rejects.toBeInstanceOf(ReservationNotOpenError);
    expect(await wallets.getBalance(orgA)).toBe(0);
    expect(await wallets.getBalance(orgB)).toBe(1);
  });

  it('extrato do mais novo para o mais antigo, em páginas pelo cursor, sem repetir nem pular (D90)', async () => {
    const org = freshOrg();
    for (let i = 1; i <= 5; i++) await wallets.grant(org, i, author, `Concessão ${i}`);
    const seen: string[] = [];
    let before: string | undefined;
    for (;;) {
      const { entries } = await wallets.listEntries(org, { limit: 2, before });
      seen.push(...entries.map((e) => e.note!));
      if (entries.length < 2) break;
      before = entries[entries.length - 1].id;
    }
    expect(seen).toEqual(['Concessão 5', 'Concessão 4', 'Concessão 3', 'Concessão 2', 'Concessão 1']);
  });

  it('cursor de um lançamento de outra carteira (mesmo mais novo) não devolve nada', async () => {
    const org = freshOrg();
    const other = freshOrg();
    await wallets.grant(org, 1, author, 'Mais antigo');
    const { entry } = await wallets.grant(other, 1, author, 'Mais novo, de outra carteira');
    // Sem o filtro por carteira no cursor, viria o lançamento mais antigo da primeira
    expect((await wallets.listEntries(org, { limit: 10, before: entry.id })).entries).toEqual([]);
  });

  it('lançamentos com o mesmo horário: o desempate pelo id pagina sem repetir nem pular', async () => {
    const org = freshOrg();
    await wallets.grant(org, 1, author, 'Cria a carteira');
    // Três lançamentos com o mesmo created_at, gravados direto no banco
    await pool.query(
      `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, author_id, note, created_at)
       SELECT gen_random_uuid()::text, w.id, 'GRANT', 1, $2, 'Empate ' || n, '2026-01-01T00:00:00Z'
         FROM creditos.wallets w, generate_series(1, 3) n WHERE w.organization_id = $1`,
      [org, author]
    );
    const seen: string[] = [];
    let before: string | undefined;
    for (;;) {
      const { entries } = await wallets.listEntries(org, { limit: 1, before });
      if (entries.length === 0) break;
      seen.push(entries[0].id);
      before = entries[0].id;
    }
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);
  });

  it('concessões simultâneas: a ordem do extrato é a ordem em que o saldo mudou (D91)', async () => {
    const org = freshOrg();
    await wallets.grant(org, 100, author, 'Base');
    const results = await Promise.all(Array.from({ length: 15 }, (_, i) => wallets.grant(org, i + 1, author, `Paralela ${i + 1}`)));
    const balanceById = new Map(results.map((r) => [r.entry.id, r.balance]));
    const { entries } = await wallets.listEntries(org, { limit: 50 });
    const balancesInStatementOrder = entries.filter((e) => balanceById.has(e.id)).map((e) => balanceById.get(e.id)!);
    expect(balancesInStatementOrder).toEqual([...balancesInStatementOrder].sort((a, b) => b - a));
  });

  it('reserva com valor inválido é erro de validação, não erro do banco', async () => {
    const org = freshOrg();
    await wallets.grant(org, 5, author, 'Saldo');
    for (const amount of [0, -1, 1.5]) {
      await expect(wallets.reserve(org, 'reg-invalido', amount, author)).rejects.toBeInstanceOf(CreditValidationError);
    }
    expect(await wallets.getBalance(org)).toBe(5);
  });

  it('a concessão não passa do teto do saldo (D89)', async () => {
    const org = freshOrg();
    await wallets.grant(org, 1, author, 'Cria a carteira');
    await pool.query(
      `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, author_id, note)
       SELECT gen_random_uuid()::text, id, 'GRANT', 999999990, $2, 'Quase no teto' FROM creditos.wallets WHERE organization_id = $1`,
      [org, author]
    );
    const err = await wallets.grant(org, 10, author, 'Passaria do teto').catch((e) => e);
    expect(err).toBeInstanceOf(CreditValidationError);
    expect(err.message).toContain('não pode passar de 1000000000');
    expect(await wallets.getBalance(org)).toBe(999999991);
  });
});

describe.skipIf(!database)('carteira de créditos pela API (integração, E-06)', () => {
  let server: Server;
  let pool: Pool;
  let appPool: Pool;
  let baseUrl: string;

  const people = {
    ana: { id: id('a1'), cpf: '20000000701', org: id('1a1') },
    bia: { id: id('b1'), cpf: '20000000884', org: id('1b1') },
    caio: { id: id('c1'), cpf: '20000000965', org: id('1c1') },
  };
  type Person = keyof typeof people;
  const userIds = Object.values(people).map((p) => p.id);
  const office = id('aaa'); // ana ADMIN, bia VIEWER
  const other = id('bbb'); // caio ADMIN
  const allOrgs = [office, other, ...Object.values(people).map((p) => p.org)];

  async function cleanup() {
    await removeWallets(pool, allOrgs);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM identidade.revoked_tokens WHERE user_id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.users WHERE id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.organizations WHERE created_by = ANY($1)', [userIds]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }

  async function api(method: string, path: string, token: string, body?: unknown) {
    const res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  async function session(who: Person, organizationId: string): Promise<string> {
    const login = (await fetch(`${baseUrl}/api/identity/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${people[who].id}@exemplo.com`, password: 'senha-segura' }),
    }).then((r) => r.json())) as any;
    if (organizationId === people[who].org) return login.token;
    const res = await api('POST', '/identity/session/organization', login.token, { organizationId });
    expect(res.status).toBe(200);
    return res.body.token;
  }

  beforeAll(async () => {
    process.env.POSTGRES_DB = database;
    process.env.JWT_SECRET ||= 'segredo-de-teste-e06-com-mais-de-32-caracteres';
    process.env.SMTP_HOST ||= 'localhost';
    process.env.FRONTEND_URL ||= 'http://localhost:3000';
    const { createApp } = await import('../../src/app');
    appPool = (await import('../../src/config/database')).pool;
    const { PostgresUserRepository } = await import('../../src/modules/identity/infra/PostgresUserRepository');
    const { PostgresOrganizationRepository } = await import('../../src/modules/identity/infra/PostgresOrganizationRepository');
    const { BcryptPasswordHasher } = await import('../../src/modules/identity/infra/BcryptPasswordHasher');
    const { User } = await import('../../src/modules/identity/domain/User');

    pool = connect(database!);
    await cleanup();
    const users = new PostgresUserRepository(pool);
    const passwordHash = await new BcryptPasswordHasher().hash('senha-segura');
    for (const [name, p] of Object.entries(people)) {
      await users.saveWithPersonalOrganization(
        new User({ id: p.id, name, email: `${p.id}@exemplo.com`, passwordHash, accountType: 'common', cpf: p.cpf }),
        { id: p.org, name, personal: true, createdBy: p.id }
      );
    }
    const orgs = new PostgresOrganizationRepository(pool);
    await orgs.createWithAdmin({ id: office, name: 'Escritório E06', personal: false, createdBy: people.ana.id });
    await orgs.addMember(office, people.bia.id, 'VIEWER', people.ana.id);
    await orgs.createWithAdmin({ id: other, name: 'Outro E06', personal: false, createdBy: people.caio.id });

    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      await cleanup();
      await pool.end();
    }
    await appPool?.end();
  });

  it('ADMIN concede e vê o extrato com o nome de quem concedeu; VIEWER vê o saldo, mas não o extrato nem concede', async () => {
    const ana = await session('ana', office);
    expect((await api('GET', '/credits/wallet', ana)).body).toEqual({ organizationId: office, balance: 0, manualGrantEnabled: true });

    const granted = await api('POST', '/credits/wallet/grants', ana, { amount: 25, note: 'Créditos do piloto' });
    expect(granted.status).toBe(201);
    expect(granted.body.balance).toBe(25);

    const statement = await api('GET', '/credits/wallet/entries', ana);
    expect(statement.status).toBe(200);
    expect(statement.body.entries).toHaveLength(1);
    expect(statement.body.entries[0]).toMatchObject({
      type: 'GRANT', amount: 25, note: 'Créditos do piloto', author: { id: people.ana.id, name: 'ana' },
    });
    expect(statement.body.nextCursor).toBeNull();

    const bia = await session('bia', office);
    expect((await api('GET', '/credits/wallet', bia)).body.balance).toBe(25);
    for (const [method, path, body] of [
      ['GET', '/credits/wallet/entries', undefined],
      ['POST', '/credits/wallet/grants', { amount: 1, note: 'Tentativa' }],
    ] as const) {
      const res = await api(method, path, bia, body);
      expect([res.status, res.body.code], `${method} ${path}`).toEqual([403, 'FORBIDDEN_OPERATION']);
    }
    expect((await api('GET', '/credits/wallet', ana)).body.balance).toBe(25);
  });

  it('a carteira de uma organização nunca aparece na outra', async () => {
    const caio = await session('caio', other);
    expect((await api('GET', '/credits/wallet', caio)).body).toEqual({ organizationId: other, balance: 0, manualGrantEnabled: true });
    expect((await api('GET', '/credits/wallet/entries', caio)).body.entries).toEqual([]);
    // Na organização pessoal, a Ana tem outra carteira
    expect((await api('GET', '/credits/wallet', await session('ana', people.ana.org))).body.balance).toBe(0);
  });

  it('concessão com dados inválidos: 400, sem lançamento', async () => {
    const ana = await session('ana', office);
    for (const body of [{ amount: 0, note: 'Zero' }, { amount: 10_001, note: 'Demais' }, { amount: 5, note: '' }, { amount: 5 }]) {
      expect((await api('POST', '/credits/wallet/grants', ana, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await api('GET', '/credits/wallet', ana)).body.balance).toBe(25);
  });
});
