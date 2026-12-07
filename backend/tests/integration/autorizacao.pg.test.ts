import { AddressInfo } from 'net';
import { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * E-04 (D75 a D79): autorização por papel, pela API de verdade (rotas, middlewares e banco).
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('autorização por papel pela API (integração, E-04)', () => {
  let server: Server;
  let pool: Pool;
  let appPool: Pool;
  let baseUrl: string;
  let orgs: any;

  const ana = 'e0400000-0000-4000-8000-00000000000a';
  const bia = 'e0400000-0000-4000-8000-00000000000b';
  const anaPessoal = 'e0400000-0000-4000-8000-000000000001';
  const biaPessoal = 'e0400000-0000-4000-8000-000000000002';
  const escritorio = 'e0400000-0000-4000-8000-000000000003';
  const userIds = [ana, bia];

  async function cleanup() {
    await pool.query('DELETE FROM identidade.revoked_tokens WHERE user_id = ANY($1)', [userIds]);
    await pool.query('DELETE FROM registros.evidence_records WHERE user_id = ANY($1)', [userIds]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM identidade.users WHERE id = ANY($1)', [userIds]);
      await client.query('DELETE FROM identidade.organizations WHERE created_by = ANY($1)', [userIds]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }

  async function api(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  const switchTo = async (token: string, organizationId: string) => {
    const res = await api('POST', '/identity/session/organization', token, { organizationId });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  const newRecord = { targetUrl: 'https://exemplo.com/pagina', title: 'Prova do escritório' };

  beforeAll(async () => {
    // O app lê a configuração ao ser importado: aponta para o banco de teste antes
    process.env.POSTGRES_DB = database;
    process.env.JWT_SECRET ||= 'segredo-de-teste-e04-com-mais-de-32-caracteres';
    // Exigidos fora de development; o teste não envia e-mails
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
    const passwordHash = await new BcryptPasswordHasher().hash('senha-segura');
    const people = [
      { id: ana, name: 'Ana E04', cpf: '20000000108', org: anaPessoal },
      { id: bia, name: 'Bia E04', cpf: '20000000299', org: biaPessoal },
    ];
    for (const p of people) {
      await users.saveWithPersonalOrganization(
        new User({ id: p.id, name: p.name, email: `${p.id}@exemplo.com`, passwordHash, accountType: 'common', cpf: p.cpf }),
        { id: p.org, name: p.name, personal: true, createdBy: p.id }
      );
    }
    orgs = new PostgresOrganizationRepository(pool);
    await orgs.createWithAdmin({ id: escritorio, name: 'Escritório E04', personal: false, createdBy: bia });
    await orgs.addMember(escritorio, ana, 'VIEWER', bia);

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

  it('papéis no escritório: consulta lê mas não cria; promovida, cria no escritório; dona não age de outra organização; removida perde o acesso', async () => {
    const login = await api('POST', '/identity/login', undefined, { email: `${ana}@exemplo.com`, password: 'senha-segura' });
    expect(login.status).toBe(200);

    // Na organização pessoal (ADMIN), tudo como antes
    const pessoal = await api('POST', '/records', login.body.token, { ...newRecord, title: 'Prova pessoal' });
    expect(pessoal.status).toBe(201);
    expect(pessoal.body.record.organizationId).toBe(anaPessoal);

    // VIEWER no escritório: lista, mas não cria (403 FORBIDDEN_OPERATION)
    let noEscritorio = await switchTo(login.body.token, escritorio);
    const lista = await api('GET', '/records', noEscritorio);
    expect(lista.status).toBe(200);
    expect(lista.body.records).toEqual([]); // o registro pessoal não aparece no escritório
    const recusado = await api('POST', '/records', noEscritorio, newRecord);
    expect(recusado.status).toBe(403);
    expect(recusado.body.code).toBe('FORBIDDEN_OPERATION');
    const capturaRecusada = await api('POST', `/records/${pessoal.body.record.id}/capture`, noEscritorio);
    expect(capturaRecusada.status).toBe(403);

    // Promovida a RECORDER: vale no pedido seguinte, com o mesmo token (D71)
    await orgs.changeRole(escritorio, ana, 'RECORDER', bia);
    const criado = await api('POST', '/records', noEscritorio, newRecord);
    expect(criado.status).toBe(201);
    expect(criado.body.record.organizationId).toBe(escritorio);
    const recordId = criado.body.record.id;
    expect((await api('PATCH', `/records/${recordId}`, noEscritorio, { title: 'Título novo' })).status).toBe(200);

    // Rebaixada a VIEWER: ainda vê, mas não edita
    await orgs.changeRole(escritorio, ana, 'VIEWER', bia);
    expect((await api('GET', `/records/${recordId}`, noEscritorio)).status).toBe(200);
    const edicao = await api('PATCH', `/records/${recordId}`, noEscritorio, { title: 'Outro' });
    expect(edicao.status).toBe(403);
    expect(edicao.body.code).toBe('FORBIDDEN_OPERATION');
    // ... nem captura o próprio registro na organização ativa (o 403 vem do papel, não da D79)
    const captura = await api('POST', `/records/${recordId}/capture`, noEscritorio);
    expect(captura.status).toBe(403);
    expect(captura.body.code).toBe('FORBIDDEN_OPERATION');

    // De volta à organização pessoal (ADMIN): o registro do escritório é 404 para a própria dona (D79)
    const naPessoal = await switchTo(noEscritorio, anaPessoal);
    for (const [method, path] of [
      ['GET', `/records/${recordId}`],
      ['POST', `/records/${recordId}/capture`],
      ['PATCH', `/records/${recordId}`],
      ['GET', `/records/${recordId}/manifest`],
      ['GET', `/records/${recordId}/file`],
    ]) {
      const res = await api(method, path, naPessoal, method === 'PATCH' ? { title: 'Pela pessoal' } : undefined);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    const listaPessoal = await api('GET', '/records', naPessoal);
    expect(listaPessoal.body.records.map((r: any) => r.id)).toEqual([pessoal.body.record.id]);
    const { rows } = await pool.query('SELECT status, title FROM registros.evidence_records WHERE id = $1', [recordId]);
    expect(rows[0]).toEqual({ status: 'PENDING', title: 'Título novo' });

    // Removida do escritório: 403 ORGANIZATION_ACCESS_ENDED, até para consultar (D72)
    noEscritorio = await switchTo(naPessoal, escritorio);
    await orgs.removeMember(escritorio, ana, bia);
    // Com o token do escritório, ela ainda é a dona e a organização do registro está ativa:
    // só o papel nulo impede que continue lendo e mexendo nos registros de onde saiu
    for (const [method, path] of [
      ['GET', '/records'],
      ['GET', `/records/${recordId}`],
      ['GET', `/records/${recordId}/file`],
      ['GET', `/records/${recordId}/manifest`],
      ['POST', `/records/${recordId}/capture`],
      ['PATCH', `/records/${recordId}`],
      ['POST', '/records'],
    ]) {
      const body = method === 'PATCH' ? { title: 'Depois de sair' } : method === 'POST' && path === '/records' ? newRecord : undefined;
      const res = await api(method, path, noEscritorio, body);
      expect([res.status, res.body.code], `${method} ${path}`).toEqual([403, 'ORGANIZATION_ACCESS_ENDED']);
    }
    // A sessão continua valendo para o que não depende da organização (trocar para a pessoal)
    expect((await api('GET', '/records', await switchTo(noEscritorio, anaPessoal))).status).toBe(200);
  });

  it('gerenciar membros continua pela organização da URL: VIEWER recebe 403, mesmo com a pessoal (ADMIN) ativa', async () => {
    // Independente do teste anterior: Ana pode ter terminado dentro ou fora do escritório
    if (await orgs.findMembershipRole(escritorio, ana)) await orgs.changeRole(escritorio, ana, 'VIEWER', bia);
    else await orgs.addMember(escritorio, ana, 'VIEWER', bia);
    const login = await api('POST', '/identity/login', undefined, { email: `${ana}@exemplo.com`, password: 'senha-segura' });
    const res = await api('PATCH', `/identity/organizations/${escritorio}/members/${bia}`, login.body.token, { role: 'VIEWER' });
    expect(res.status).toBe(403);
  });
});
