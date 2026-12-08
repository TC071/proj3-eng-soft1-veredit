import { AddressInfo } from 'net';
import { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * E-08 (N2, ADR 7, ADR 11, D81): compartilhamento explícito pela API no PostgreSQL de verdade.
 * Cobre criação, listagem, revogação, filtro scope=shared|mine, validação de membro ativo e
 * revogação automática de compartilhamentos individuais quando o membro sai e volta.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('compartilhamento explícito pela API (integração, E-08)', () => {
  let server: Server;
  let pool: Pool;
  let appPool: Pool;
  let baseUrl: string;

  const id = (n: string) => `e0800000-0000-4000-8000-${n.padStart(12, '0')}`;
  const ana = id('a');
  const bia = id('b');
  const caio = id('c');
  const userIds = [ana, bia, caio];
  const orgA = id('aa');
  const orgB = id('bb');

  let tokAnaA: string;
  let tokBiaA: string;
  let tokCaioB: string;
  let recordAnaA: string;

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        'DELETE FROM registros.evidence_shares WHERE record_id IN (SELECT id FROM registros.evidence_records WHERE user_id = ANY($1))',
        [userIds]
      );
      await client.query('DELETE FROM registros.evidence_records WHERE user_id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.revoked_tokens WHERE user_id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.memberships WHERE user_id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.users WHERE id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.organizations WHERE created_by = ANY($1)', [userIds]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function api(method: string, urlPath: string, token?: string, body?: unknown) {
    const res = await fetch(`${baseUrl}/api${urlPath}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, body: json };
  }

  async function loginAndSwitch(email: string, orgId: string): Promise<string> {
    const login = await api('POST', '/identity/login', undefined, { email, password: 'senha-segura' });
    expect(login.status).toBe(200);
    const sw = await api('POST', '/identity/session/organization', login.body.token, { organizationId: orgId });
    expect(sw.status).toBe(200);
    return sw.body.token;
  }

  beforeAll(async () => {
    process.env.POSTGRES_DB = database;
    process.env.JWT_SECRET ||= 'segredo-de-teste-e08-com-mais-de-32-caracteres';
    process.env.SMTP_HOST ||= 'localhost';
    process.env.FRONTEND_URL ||= 'http://localhost:3000';
    const { createApp } = await import('../../src/app');
    appPool = (await import('../../src/config/database')).pool;
    const { PostgresUserRepository } = await import('../../src/modules/identity/infra/PostgresUserRepository');
    const { PostgresOrganizationRepository } = await import('../../src/modules/identity/infra/PostgresOrganizationRepository');
    const { BcryptPasswordHasher } = await import('../../src/modules/identity/infra/BcryptPasswordHasher');
    const { User } = await import('../../src/modules/identity/domain/User');

    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    await cleanup();

    const users = new PostgresUserRepository(pool);
    const orgs = new PostgresOrganizationRepository(pool);
    const hash = await new BcryptPasswordHasher().hash('senha-segura');

    await users.saveWithPersonalOrganization(
      new User({ id: ana, name: 'Ana', email: 'ana-e08@exemplo.com', passwordHash: hash, accountType: 'common', cpf: '30000000116' }),
      { id: id('1a'), name: 'Ana', personal: true, createdBy: ana }
    );
    await users.saveWithPersonalOrganization(
      new User({ id: bia, name: 'Bia', email: 'bia-e08@exemplo.com', passwordHash: hash, accountType: 'common', cpf: '30000000205' }),
      { id: id('1b'), name: 'Bia', personal: true, createdBy: bia }
    );
    await users.saveWithPersonalOrganization(
      new User({ id: caio, name: 'Caio', email: 'caio-e08@exemplo.com', passwordHash: hash, accountType: 'common', cpf: '30000000388' }),
      { id: id('1c'), name: 'Caio', personal: true, createdBy: caio }
    );

    await orgs.createWithAdmin({ id: orgA, name: 'Escritório A', personal: false, createdBy: ana });
    await orgs.addMember(orgA, bia, 'VIEWER', ana);
    await orgs.createWithAdmin({ id: orgB, name: 'Escritório B', personal: false, createdBy: caio });

    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    tokAnaA = await loginAndSwitch('ana-e08@exemplo.com', orgA);
    tokBiaA = await loginAndSwitch('bia-e08@exemplo.com', orgA);
    tokCaioB = await loginAndSwitch('caio-e08@exemplo.com', orgB);

    const created = await api('POST', '/records', tokAnaA, {
      targetUrl: 'https://exemplo.com/e08',
      title: 'Registro compartilhável',
    });
    expect(created.status).toBe(201);
    recordAnaA = created.body.record.id;
  });

  beforeEach(async () => {
    await pool.query(
      'UPDATE registros.evidence_shares SET revoked_at = now() WHERE record_id = $1 AND revoked_at IS NULL',
      [recordAnaA]
    );
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (pool) {
      await cleanup();
      await pool.end();
    }
    if (appPool) await appPool.end();
  });

  it('compartilhar, filtrar scope=shared e revogar pela API funciona e bloqueia não-membro', async () => {
    // Caio não é membro da orgA -> 400
    const bad = await api('POST', `/records/${recordAnaA}/shares`, tokAnaA, { sharedWithUserId: caio });
    expect(bad.status).toBe(400);

    // Antes de compartilhar, Bia não vê o registro
    expect((await api('GET', '/records?scope=shared', tokBiaA)).body.records).toHaveLength(0);

    // Ana compartilha com Bia -> 201
    const shared = await api('POST', `/records/${recordAnaA}/shares`, tokAnaA, { sharedWithUserId: bia });
    expect(shared.status).toBe(201);
    expect(shared.body.share.sharedWithUser).toEqual({ id: bia, name: 'Bia' });

    // Bia vê em scope=shared e não em scope=mine
    expect((await api('GET', '/records?scope=shared', tokBiaA)).body.records.map((r: any) => r.id)).toEqual([recordAnaA]);
    expect((await api('GET', '/records?scope=mine', tokBiaA)).body.records).toHaveLength(0);

    // Bia (VIEWER) não pode recompartilhar -> 403
    expect((await api('POST', `/records/${recordAnaA}/shares`, tokBiaA, { sharedWithUserId: null })).status).toBe(403);

    // Caio (outra org) continua sem ver -> 404
    expect((await api('GET', `/records/${recordAnaA}`, tokCaioB)).status).toBe(404);

    // Ana revoga -> Bia deixa de ver imediatamente
    const del = await api('DELETE', `/records/${recordAnaA}/shares/${shared.body.share.id}`, tokAnaA);
    expect(del.status).toBe(204);
    expect((await api('GET', '/records?scope=shared', tokBiaA)).body.records).toHaveLength(0);
  });

  it('remover membro revoga compartilhamentos individuais: se voltar à organização, não recupera acesso antigo (D81)', async () => {
    const shared = await api('POST', `/records/${recordAnaA}/shares`, tokAnaA, { sharedWithUserId: bia });
    expect(shared.status).toBe(201);

    // Ana remove Bia da organização
    const removed = await api('DELETE', `/identity/organizations/${orgA}/members/${bia}`, tokAnaA);
    expect(removed.status).toBe(204);

    // Ana readiciona Bia na organização
    const readded = await api('POST', `/identity/organizations/${orgA}/members`, tokAnaA, {
      email: 'bia-e08@exemplo.com',
      role: 'VIEWER',
    });
    expect(readded.status).toBe(201);

    // O compartilhamento antigo foi revogado: Bia volta sem acesso ao registro anterior
    expect((await api('GET', '/records?scope=shared', tokBiaA)).body.records).toHaveLength(0);
    expect((await api('GET', `/records/${recordAnaA}`, tokBiaA)).status).toBe(404);
  });
});
