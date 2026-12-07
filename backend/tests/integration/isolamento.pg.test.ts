import { AddressInfo } from 'net';
import { Server } from 'http';
import { createHash, randomUUID } from 'crypto';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * E-05 (D80 a D83): isolamento dos registros, pela API de verdade (rotas, middlewares e banco).
 * Aceite da sprint: com duas organizações, uma nunca lista, vê, baixa, captura nem edita os
 * registros da outra. Dentro da organização, só quem capturou vê, até compartilhar (ADR 11).
 * Os compartilhamentos entram por SQL: as rotas para criá-los são do E-08.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('isolamento dos registros pela API (integração, E-05)', () => {
  let server: Server;
  let pool: Pool;
  let appPool: Pool;
  let baseUrl: string;
  let storageDir: string;

  const id = (n: string) => `e0500000-0000-4000-8000-${n.padStart(12, '0')}`;
  const people = {
    ana: { id: id('a'), cpf: '20000000370', org: id('1a') },
    bia: { id: id('b'), cpf: '20000000450', org: id('1b') },
    caio: { id: id('c'), cpf: '20000000531', org: id('1c') },
    dani: { id: id('d'), cpf: '20000000612', org: id('1d') },
  };
  type Person = keyof typeof people;
  const userIds = Object.values(people).map((p) => p.id);
  const orgA = id('aa'); // ana ADMIN, bia RECORDER, dani VIEWER
  const orgB = id('bb'); // caio ADMIN, ana RECORDER

  const tokens = new Map<string, string>();
  const records: Record<string, string> = {};

  async function cleanup() {
    // Compartilhamentos não são apagados e registros concluídos são imutáveis (E-01): para limpar
    // os dados do teste, as regras ficam desligadas só nesta transação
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

  async function api(method: string, urlPath: string, token: string, body?: unknown) {
    const res = await fetch(`${baseUrl}/api${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, body: json, text };
  }

  /** Token de `who` com `organizationId` ativa (login na pessoal e, se preciso, troca). */
  async function session(who: Person, organizationId: string): Promise<string> {
    const key = `${who}:${organizationId}`;
    if (tokens.has(key)) return tokens.get(key)!;
    const login = await fetch(`${baseUrl}/api/identity/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${people[who].id}@exemplo.com`, password: 'senha-segura' }),
    }).then((r) => r.json() as any);
    let token: string = login.token;
    if (organizationId !== people[who].org) {
      const res = await api('POST', '/identity/session/organization', token, { organizationId });
      expect(res.status).toBe(200);
      token = res.body.token;
    }
    tokens.set(key, token);
    return token;
  }

  async function createRecord(who: Person, organizationId: string, title: string): Promise<string> {
    const res = await api('POST', '/records', await session(who, organizationId), { targetUrl: 'https://exemplo.com/pagina', title });
    expect(res.status).toBe(201);
    return res.body.record.id;
  }

  /** Conclui o registro direto no banco (sem navegador), com arquivo e manifesto de verdade no disco. */
  async function complete(recordId: string) {
    const file = path.join(storageDir, `evidence_${recordId}.png`);
    const manifest = path.join(storageDir, `manifest_${recordId}.json`);
    await writeFile(file, `png de ${recordId}`);
    await writeFile(manifest, `{"recordId":"${recordId}"}`);
    const sha = (text: string) => createHash('sha256').update(text).digest('hex');
    await pool.query(`UPDATE registros.evidence_records SET status = 'CAPTURING', started_at = now() WHERE id = $1`, [recordId]);
    await pool.query(
      `UPDATE registros.evidence_records
          SET status = 'COMPLETED', file_path = $2, sha256_hash = $3, captured_at = now(), finished_at = now(),
              metadata = jsonb_build_object('manifest', jsonb_build_object('filePath', $4::text, 'sha256', $5::text))
        WHERE id = $1`,
      [recordId, file, sha(`png de ${recordId}`), manifest, sha(`{"recordId":"${recordId}"}`)]
    );
  }

  async function share(recordId: string, withUser: Person | null, by: Person) {
    const shareId = randomUUID();
    await pool.query(
      'INSERT INTO registros.evidence_shares (id, record_id, shared_with_user_id, shared_by) VALUES ($1, $2, $3, $4)',
      [shareId, recordId, withUser ? people[withUser].id : null, people[by].id]
    );
    return shareId;
  }
  const revoke = (shareId: string) =>
    pool.query('UPDATE registros.evidence_shares SET revoked_at = now() WHERE id = $1', [shareId]);
  const revokeAll = () =>
    pool.query(
      'UPDATE registros.evidence_shares SET revoked_at = now() WHERE revoked_at IS NULL AND shared_by = ANY($1)',
      [userIds]
    );

  /** As rotas de leitura e de ação sobre um registro, e o que cada uma deve responder. */
  async function probe(token: string, recordId: string) {
    return {
      details: (await api('GET', `/records/${recordId}`, token)).status,
      file: (await api('GET', `/records/${recordId}/file`, token)).status,
      manifest: (await api('GET', `/records/${recordId}/manifest`, token)).status,
      capture: (await api('POST', `/records/${recordId}/capture`, token)).status,
      annotate: (await api('PATCH', `/records/${recordId}`, token, { title: 'Alterado por outro' })).status,
    };
  }
  const HIDDEN = { details: 404, file: 404, manifest: 404, capture: 404, annotate: 404 };
  // VIEWER não captura nem edita nada (E-04): o papel é recusado antes de o registro ser buscado
  const HIDDEN_FROM_VIEWER = { ...HIDDEN, capture: 403, annotate: 403 };
  const listIds = async (token: string) => (await api('GET', '/records', token)).body.records.map((r: any) => r.id).sort();

  beforeAll(async () => {
    storageDir = await mkdtemp(path.join(tmpdir(), 'veridit-e05-'));
    process.env.POSTGRES_DB = database;
    process.env.JWT_SECRET ||= 'segredo-de-teste-e05-com-mais-de-32-caracteres';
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
    for (const [name, p] of Object.entries(people)) {
      await users.saveWithPersonalOrganization(
        new User({ id: p.id, name, email: `${p.id}@exemplo.com`, passwordHash, accountType: 'common', cpf: p.cpf }),
        { id: p.org, name, personal: true, createdBy: p.id }
      );
    }
    const orgs = new PostgresOrganizationRepository(pool);
    await orgs.createWithAdmin({ id: orgA, name: 'Escritório A', personal: false, createdBy: people.ana.id });
    await orgs.addMember(orgA, people.bia.id, 'RECORDER', people.ana.id);
    await orgs.addMember(orgA, people.dani.id, 'VIEWER', people.ana.id);
    await orgs.createWithAdmin({ id: orgB, name: 'Escritório B', personal: false, createdBy: people.caio.id });
    await orgs.addMember(orgB, people.ana.id, 'RECORDER', people.caio.id);

    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    records.anaA = await createRecord('ana', orgA, 'Da Ana no A');
    records.biaA = await createRecord('bia', orgA, 'Da Bia no A');
    records.caioB = await createRecord('caio', orgB, 'Do Caio no B');
    records.anaB = await createRecord('ana', orgB, 'Da Ana no B');
    // Todos concluídos: se o isolamento regredir, a captura indevida responde 409 (a prova não é
    // refeita) em vez de rodar o navegador de verdade, e o teste falha sem efeito colateral
    for (const recordId of Object.values(records)) await complete(recordId);
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) {
      await cleanup();
      await pool.end();
    }
    await appPool?.end();
    if (storageDir) await rm(storageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await revokeAll();
  });

  describe('entre organizações (aceite)', () => {
    it('cada um lista só o que vê na organização ativa', async () => {
      expect(await listIds(await session('ana', orgA))).toEqual([records.anaA]);
      expect(await listIds(await session('ana', orgB))).toEqual([records.anaB]);
      expect(await listIds(await session('caio', orgB))).toEqual([records.caioB]);
      expect(await listIds(await session('bia', orgA))).toEqual([records.biaA]);
      expect(await listIds(await session('ana', people.ana.org))).toEqual([]);
    });

    it('o ADMIN da B não vê, não baixa, não captura nem edita os registros da A, nem com o id certo', async () => {
      const caio = await session('caio', orgB);
      expect(await probe(caio, records.anaA)).toEqual(HIDDEN);
      expect(await probe(caio, records.biaA)).toEqual(HIDDEN);
    });

    it('o mesmo usuário, membro das duas, não alcança os registros da A com a B ativa, nem os da B com a A ativa', async () => {
      expect(await probe(await session('ana', orgB), records.anaA)).toEqual(HIDDEN);
      expect(await probe(await session('ana', orgA), records.anaB)).toEqual(HIDDEN);
      expect(await probe(await session('ana', orgA), records.caioB)).toEqual(HIDDEN);
    });

    it('compartilhar com a organização inteira não abre o registro para a outra organização', async () => {
      await share(records.anaA, null, 'ana');
      const caio = await session('caio', orgB);
      expect(await probe(caio, records.anaA)).toEqual(HIDDEN);
      expect(await listIds(caio)).toEqual([records.caioB]);
      // ana com a B ativa também não vê o registro dela da A, mesmo compartilhado
      expect(await listIds(await session('ana', orgB))).toEqual([records.anaB]);
    });

    it('nada no corpo das respostas da B traz dados da A', async () => {
      await share(records.anaA, null, 'ana');
      const caio = await session('caio', orgB);
      const texts = [
        (await api('GET', '/records', caio)).text,
        (await api('GET', `/records/${records.anaA}`, caio)).text,
        (await api('GET', `/records/${records.anaA}/file`, caio)).text,
      ];
      for (const text of texts) {
        expect(text).not.toContain('Da Ana no A');
        expect(text).not.toContain(`png de ${records.anaA}`);
      }
    });
  });

  describe('dentro da organização (ADR 11)', () => {
    it('outro membro não vê o registro de quem capturou enquanto não for compartilhado', async () => {
      expect(await probe(await session('bia', orgA), records.anaA)).toEqual(HIDDEN);
      expect(await probe(await session('dani', orgA), records.anaA)).toEqual(HIDDEN_FROM_VIEWER);
    });

    it('compartilhado com a Bia: ela vê e baixa (SHARED), mas não captura nem edita; a Dani continua sem ver', async () => {
      await share(records.anaA, 'bia', 'ana');
      const bia = await session('bia', orgA);
      expect(await probe(bia, records.anaA)).toEqual({ details: 200, file: 200, manifest: 200, capture: 403, annotate: 403 });

      const details = await api('GET', `/records/${records.anaA}`, bia);
      expect(details.body.access).toBe('SHARED');
      expect(details.body.responsibleUser).toEqual({ id: people.ana.id, name: 'ana' });
      expect(details.body.isEvidenceGuaranteed).toBe(false); // sem código HTTP gravado: só confere que os arquivos batem
      expect(details.body.isIntegrityValid).toBe(true);
      expect((await api('GET', `/records/${records.anaA}/file`, bia)).text).toBe(`png de ${records.anaA}`);

      const capture = await api('POST', `/records/${records.anaA}/capture`, bia);
      expect(capture.body.code).toBe('FORBIDDEN_OPERATION');

      const list = (await api('GET', '/records', bia)).body.records;
      expect(list.map((r: any) => [r.id, r.access]).sort()).toEqual(
        [[records.anaA, 'SHARED'], [records.biaA, 'OWNER']].sort()
      );
      expect(await probe(await session('dani', orgA), records.anaA)).toEqual(HIDDEN_FROM_VIEWER);

      const { rows } = await pool.query('SELECT title FROM registros.evidence_records WHERE id = $1', [records.anaA]);
      expect(rows[0].title).toBe('Da Ana no A');
    });

    it('compartilhado com a organização inteira: a Dani (VIEWER) vê e baixa; revogado, volta a não ver', async () => {
      const shareId = await share(records.anaA, null, 'ana');
      const dani = await session('dani', orgA);
      expect(await probe(dani, records.anaA)).toEqual({ details: 200, file: 200, manifest: 200, capture: 403, annotate: 403 });
      expect(await listIds(dani)).toEqual([records.anaA]);

      await revoke(shareId);
      expect(await probe(dani, records.anaA)).toEqual(HIDDEN_FROM_VIEWER);
      expect(await listIds(dani)).toEqual([]);
    });

    it('quem capturou continua OWNER, com o registro compartilhado com a Bia e com a organização inteira', async () => {
      await share(records.anaA, 'bia', 'ana');
      await share(records.anaA, null, 'ana');
      const ana = await session('ana', orgA);
      expect((await api('GET', `/records/${records.anaA}`, ana)).body.access).toBe('OWNER');
      expect((await api('GET', '/records', ana)).body.records.map((r: any) => r.access)).toEqual(['OWNER']);
      // e continua podendo editar o próprio registro (volta o título para os outros testes)
      expect((await api('PATCH', `/records/${records.anaA}`, ana, { title: 'Editado pela Ana' })).status).toBe(200);
      expect((await api('PATCH', `/records/${records.anaA}`, ana, { title: 'Da Ana no A' })).status).toBe(200);
    });
  });
});
