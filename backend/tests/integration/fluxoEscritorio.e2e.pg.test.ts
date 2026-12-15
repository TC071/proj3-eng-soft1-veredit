import { AddressInfo } from 'net';
import { Server } from 'http';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * E-11 + C-08: fluxo ponta a ponta do escritório pela API real (PostgreSQL + rotas + middlewares).
 * Admin cria organização -> adiciona Registrador e Consulta -> concede créditos ->
 * Registrador cria registro, valida bloqueio sem saldo e compartilha ->
 * Consulta vê em "compartilhadas comigo" mas não cria, edita, captura nem recompartilha ->
 * Logout revoga o token imediatamente.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('fluxo completo do escritório (E2E API, E-11)', () => {
  let server: Server;
  let pool: Pool;
  let appPool: Pool;
  let baseUrl: string;

  const emails = [
    'admin-e11@exemplo.com',
    'registrador-e11@exemplo.com',
    'consulta-e11@exemplo.com',
  ];

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      const { rows } = await client.query('SELECT id FROM identidade.users WHERE email = ANY($1)', [emails]);
      const userIds = rows.map((r) => r.id);
      if (userIds.length > 0) {
        const orgRes = await client.query('SELECT id FROM identidade.organizations WHERE created_by = ANY($1)', [userIds]);
        const orgIds = orgRes.rows.map((r) => r.id);
        if (orgIds.length > 0) {
          await client.query(
            'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = ANY($1))',
            [orgIds]
          );
          await client.query('DELETE FROM creditos.wallets WHERE organization_id = ANY($1)', [orgIds]);
          await client.query('DELETE FROM creditos.purchases WHERE organization_id = ANY($1)', [orgIds]);
        }
        await client.query(
          'DELETE FROM registros.evidence_shares WHERE record_id IN (SELECT id FROM registros.evidence_records WHERE user_id = ANY($1))',
          [userIds]
        );
        await client.query('DELETE FROM registros.evidence_records WHERE user_id = ANY($1)', [userIds]);
        await client.query('DELETE FROM identidade.revoked_tokens WHERE user_id = ANY($1)', [userIds]);
        await client.query('DELETE FROM identidade.memberships WHERE user_id = ANY($1)', [userIds]);
        await client.query('DELETE FROM identidade.users WHERE id = ANY($1)', [userIds]);
        await client.query('DELETE FROM identidade.organizations WHERE created_by = ANY($1)', [userIds]);
      }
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

  beforeAll(async () => {
    process.env.POSTGRES_DB = database;
    process.env.JWT_SECRET ||= 'segredo-de-teste-e11-com-mais-de-32-caracteres';
    process.env.SMTP_HOST ||= 'localhost';
    process.env.FRONTEND_URL ||= 'http://localhost:3000';

    const { createApp } = await import('../../src/app');
    appPool = (await import('../../src/config/database')).pool;
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    await cleanup();

    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
    await appPool.end();
    await pool.end();
  });

  it('executa a jornada completa: cadastro, organização, papéis, carteira, compartilhamento e logout', async () => {
    // 1. Cadastro dos 3 usuários (REQ 01 + organização pessoal automática)
    const regAdmin = await api('POST', '/identity/register', undefined, {
      name: 'Admin Escritório',
      email: emails[0],
      password: 'senha-segura-123',
      accountType: 'lawyer',
      cpf: '40000000124',
      oab: '123456/BA',
    });
    expect(regAdmin.status).toBe(201);

    const regRecorder = await api('POST', '/identity/register', undefined, {
      name: 'Membro Registrador',
      email: emails[1],
      password: 'senha-segura-123',
      accountType: 'common',
      cpf: '40000000205',
    });
    expect(regRecorder.status).toBe(201);

    const regViewer = await api('POST', '/identity/register', undefined, {
      name: 'Membro Consulta',
      email: emails[2],
      password: 'senha-segura-123',
      accountType: 'common',
      cpf: '40000000396',
    });
    expect(regViewer.status).toBe(201);
    const viewerId = regViewer.body.user.id as string;

    // 2. Login (REQ 03)
    const loginAdmin = await api('POST', '/identity/login', undefined, { email: emails[0], password: 'senha-segura-123' });
    const loginRecorder = await api('POST', '/identity/login', undefined, { email: emails[1], password: 'senha-segura-123' });
    const loginViewer = await api('POST', '/identity/login', undefined, { email: emails[2], password: 'senha-segura-123' });
    expect([loginAdmin.status, loginRecorder.status, loginViewer.status]).toEqual([200, 200, 200]);

    // 3. Admin cria organização do escritório e adiciona Registrador + Consulta (E-02)
    const orgRes = await api('POST', '/identity/organizations', loginAdmin.body.token, { name: 'Escritório Veridit E2E' });
    expect(orgRes.status).toBe(201);
    const orgId = orgRes.body.organization.id as string;

    expect(
      (await api('POST', `/identity/organizations/${orgId}/members`, loginAdmin.body.token, {
        email: emails[1],
        role: 'RECORDER',
      })).status
    ).toBe(201);
    expect(
      (await api('POST', `/identity/organizations/${orgId}/members`, loginAdmin.body.token, {
        email: emails[2],
        role: 'VIEWER',
      })).status
    ).toBe(201);

    // 4. Todos trocam para a organização do escritório (E-03)
    const tokAdmin = (await api('POST', '/identity/session/organization', loginAdmin.body.token, { organizationId: orgId })).body.token;
    const tokRecorder = (await api('POST', '/identity/session/organization', loginRecorder.body.token, { organizationId: orgId })).body.token;
    const tokViewer = (await api('POST', '/identity/session/organization', loginViewer.body.token, { organizationId: orgId })).body.token;

    // 5. Consulta não pode criar registro (E-04)
    const viewerCreate = await api('POST', '/records', tokViewer, {
      targetUrl: 'https://github.com',
      title: 'Tentativa do consulta',
    });
    expect(viewerCreate.status).toBe(403);
    expect(viewerCreate.body.code).toBe('FORBIDDEN_OPERATION');

    // 6. Registrador cria registro (REQ 08), tenta capturar com saldo 0 -> 402 INSUFFICIENT_CREDITS (E-07)
    const recRes = await api('POST', '/records', tokRecorder, {
      targetUrl: 'https://github.com',
      title: 'Prova do escritório',
      internalReference: 'Proc. 001/2026',
    });
    expect(recRes.status).toBe(201);
    const recordId = recRes.body.record.id as string;

    const noCreditsCap = await api('POST', `/records/${recordId}/capture`, tokRecorder);
    expect(noCreditsCap.status).toBe(402);
    expect(noCreditsCap.body.code).toBe('INSUFFICIENT_CREDITS');

    // 7. Admin concede 3 créditos (E-06); Registrador vê o saldo compartilhado = 3
    const grantRes = await api('POST', '/credits/wallet/grants', tokAdmin, {
      amount: 3,
      note: 'Créditos iniciais E2E',
    });
    expect(grantRes.status).toBe(201);
    expect(grantRes.body.balance).toBe(3);

    const recorderWallet = await api('GET', '/credits/wallet', tokRecorder);
    expect(recorderWallet.status).toBe(200);
    expect(recorderWallet.body.balance).toBe(3);

    // 7b. R4 (REQ 05 e 06): Admin compra o pacote Básico (PIX simulado) e declara que pagou.
    //     Registrador não compra (credits:purchase é do ADMIN) e não vê a compra de outro (404)
    const packages = await api('GET', '/credits/packages', tokRecorder);
    expect(packages.status).toBe(200);
    const basic = packages.body.packages.find((p: any) => p.code === 'BASIC');
    expect(basic).toMatchObject({ credits: 10, pricePerCreditCents: 500, totalCents: 5000 });

    const billing = {
      fullName: 'Admin Escritório',
      email: emails[0],
      phone: '(71) 98765-4321',
      cpf: '529.982.247-25',
      cep: '40170-110',
      street: 'Av. Adhemar de Barros',
      number: '100',
      district: 'Ondina',
      city: 'Salvador',
      state: 'BA',
    };
    expect((await api('POST', '/credits/purchases', tokRecorder, { packageId: basic.id, billing })).status).toBe(403);
    const purchaseRes = await api('POST', '/credits/purchases', tokAdmin, { packageId: basic.id, billing });
    expect(purchaseRes.status).toBe(201);
    const purchase = purchaseRes.body.purchase;
    expect(purchase.status).toBe('PENDING');
    expect(purchase.payment.pixCopyPaste).toContain('br.gov.bcb.pix');
    expect(purchase.payment.pixCopyPaste).toContain('540550.00');
    expect(purchase.payment.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect((await api('GET', `/credits/purchases/${purchase.id}`, tokRecorder)).status).toBe(404);

    const confirmRes = await api('POST', `/credits/purchases/${purchase.id}/confirm`, tokAdmin);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.balance).toBe(13);
    expect(confirmRes.body.purchase).toMatchObject({ status: 'APPROVED', confirmationMethod: 'SELF_DECLARED' });
    // Duplo clique: 409 e nada creditado de novo
    const again = await api('POST', `/credits/purchases/${purchase.id}/confirm`, tokAdmin);
    expect([again.status, again.body.code]).toEqual([409, 'PURCHASE_NOT_PENDING']);
    expect((await api('GET', '/credits/wallet', tokRecorder)).body.balance).toBe(13);

    const statement = await api('GET', '/credits/wallet/entries', tokAdmin);
    expect(statement.body.entries[0]).toMatchObject({ type: 'PURCHASE', amount: 10, purchaseId: purchase.id });

    // 8. Registrador compartilha com Consulta (E-08); Consulta vê em scope=shared mas não edita/recompartilha
    const shareRes = await api('POST', `/records/${recordId}/shares`, tokRecorder, { sharedWithUserId: viewerId });
    expect(shareRes.status).toBe(201);

    const viewerList = await api('GET', '/records?scope=shared', tokViewer);
    expect(viewerList.status).toBe(200);
    expect(viewerList.body.records.map((r: any) => r.id)).toEqual([recordId]);

    const viewerDetails = await api('GET', `/records/${recordId}`, tokViewer);
    expect(viewerDetails.status).toBe(200);
    expect(viewerDetails.body.access).toBe('SHARED');
    expect(viewerDetails.body.responsibleUser.name).toBe('Membro Registrador');

    expect((await api('PATCH', `/records/${recordId}`, tokViewer, { title: 'Editado' })).status).toBe(403);
    expect((await api('POST', `/records/${recordId}/shares`, tokViewer, { sharedWithUserId: null })).status).toBe(403);

    // 9. Logout revoga o token imediatamente (REQ 04, E-10)
    expect((await api('POST', '/identity/logout', tokAdmin)).status).toBe(204);
    expect((await api('GET', '/credits/wallet', tokAdmin)).status).toBe(401);
  });
});
