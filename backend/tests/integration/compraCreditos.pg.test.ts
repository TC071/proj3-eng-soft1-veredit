import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresWalletRepository } from '../../src/modules/credits/infra/PostgresWalletRepository';
import { PostgresPurchaseRepository } from '../../src/modules/credits/infra/PostgresPurchaseRepository';
import { PostgresCreditPackageCatalog } from '../../src/modules/credits/infra/PostgresCreditPackageCatalog';
import { NewPurchase } from '../../src/modules/credits/domain/Purchase';
import {
  PurchaseExpiredError,
  PurchaseNotFoundError,
  PurchaseNotPendingError,
} from '../../src/modules/credits/domain/PurchaseErrors';

/**
 * R4 (REQ 05, P4, P5): compra de créditos no PostgreSQL de verdade. Migração, crédito exatamente
 * uma vez com confirmações concorrentes, índice único, transições condicionais, expiração e retenção.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

const id = (n: string) => `e4000000-0000-4000-8000-${n.padStart(12, '0')}`;
const BASIC_ID = '7a1f0000-0000-4000-8000-000000000001';

function connect(db: string) {
  return new Pool({
    host: process.env.POSTGRES_HOST || 'localhost',
    port: Number(process.env.POSTGRES_PORT || 5432),
    database: db,
    user: process.env.POSTGRES_USER || 'veridit_user',
    password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
  });
}

/** Extrato e compras não se apagam: as regras ficam desligadas só nesta transação de limpeza. */
async function cleanup(pool: Pool, organizationIds: string[]) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = ANY($1))',
      [organizationIds]
    );
    await client.query('DELETE FROM creditos.wallets WHERE organization_id = ANY($1)', [organizationIds]);
    await client.query('DELETE FROM creditos.purchases WHERE organization_id = ANY($1)', [organizationIds]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

describe.skipIf(!database)('compra de créditos no PostgreSQL (integração, R4)', () => {
  let pool: Pool;
  let wallets: PostgresWalletRepository;
  let purchases: PostgresPurchaseRepository;
  const orgs = Array.from({ length: 20 }, (_, i) => id(`9${String(i).padStart(2, '0')}`));
  let next = 0;
  const freshOrg = () => orgs[next++];
  const buyer = id('b');

  const draft = (organizationId: string, overrides: Partial<NewPurchase> = {}): NewPurchase => ({
    organizationId,
    buyerId: buyer,
    packageId: BASIC_ID,
    packageName: 'Básico',
    credits: 10,
    pricePerCreditCents: 500,
    totalCents: 5000,
    billing: {
      fullName: 'Ana Souza',
      email: 'ana@exemplo.com',
      cpf: '52998224725',
      phone: '71987654321',
      cep: '40170110',
      street: 'Av. Adhemar de Barros',
      number: '1',
      complement: null,
      district: 'Ondina',
      city: 'Salvador',
      state: 'BA',
    },
    paymentMethod: 'PIX',
    payment: { transactionId: 'ABCDEFGHJKLMNPQRSTUVWXYZ2', pixCopyPaste: '00020126...6304ABCD' },
    expiresAt: new Date(Date.now() + 30 * 60_000),
    ...overrides,
  });

  beforeAll(async () => {
    pool = connect(database!);
    await cleanup(pool, orgs);
    wallets = new PostgresWalletRepository(pool);
    purchases = new PostgresPurchaseRepository(pool);
  });

  afterAll(async () => {
    await cleanup(pool, orgs);
    await pool.end();
  });

  it('migração: os três pacotes da P1, em centavos e na ordem', async () => {
    const list = await new PostgresCreditPackageCatalog(pool).listActive();
    expect(list.map((p) => [p.code, p.credits, p.pricePerCreditCents, p.totalCents])).toEqual([
      ['BASIC', 10, 500, 5000],
      ['MEDIUM', 50, 450, 22500],
      ['PREMIUM', 200, 400, 80000],
    ]);
  });

  it('dez confirmações simultâneas: credita exatamente uma vez', async () => {
    const org = freshOrg();
    const p = await purchases.create(draft(org));
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => wallets.creditPurchase({ organizationId: org, purchaseId: p.id, confirmedBy: buyer, now: new Date() }))
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]) {
      expect(r.reason).toBeInstanceOf(PurchaseNotPendingError);
    }
    expect(await wallets.getBalance(org)).toBe(10);
    const { rows } = await pool.query(
      `SELECT type, amount, purchase_id, record_id FROM creditos.ledger_entries e
         JOIN creditos.wallets w ON w.id = e.wallet_id WHERE w.organization_id = $1`,
      [org]
    );
    expect(rows).toEqual([{ type: 'PURCHASE', amount: 10, purchase_id: p.id, record_id: null }]);
    expect((await purchases.findById(org, p.id))!).toMatchObject({ status: 'APPROVED', confirmationMethod: 'SELF_DECLARED', resolvedBy: buyer });
  });

  it('o extrato mostra o lançamento PURCHASE com a compra e a marca de pagamento declarado', async () => {
    const org = freshOrg();
    const p = await purchases.create(draft(org));
    await wallets.creditPurchase({ organizationId: org, purchaseId: p.id, confirmedBy: buyer, now: new Date() });
    const [entry] = (await wallets.listEntries(org, { limit: 10 })).entries;
    expect(entry).toMatchObject({ type: 'PURCHASE', amount: 10, purchaseId: p.id, recordId: null });
    expect(entry.note).toContain('pagamento declarado pelo comprador');
  });

  it('índice único: um segundo PURCHASE da mesma compra é recusado pelo banco', async () => {
    const org = freshOrg();
    const p = await purchases.create(draft(org));
    await wallets.creditPurchase({ organizationId: org, purchaseId: p.id, confirmedBy: buyer, now: new Date() });
    const err = await pool
      .query(
        `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, purchase_id, author_id)
         SELECT $1, w.id, 'PURCHASE', 10, $2, $3 FROM creditos.wallets w WHERE w.organization_id = $4`,
        [id('dup1'), p.id, buyer, org]
      )
      .catch((e) => e);
    expect(err.code).toBe('23505');
    expect(await wallets.getBalance(org)).toBe(10);
  });

  it('o banco recusa PURCHASE de compra pendente, com valor diferente ou em carteira de outra organização', async () => {
    const org = freshOrg();
    const other = freshOrg();
    await wallets.grant(other, 1, buyer, 'Cria a carteira');
    const pending = await purchases.create(draft(org));
    await wallets.grant(org, 1, buyer, 'Cria a carteira');
    const insert = (purchaseId: string, amount: number, walletOrg: string, entryId: string) =>
      pool
        .query(
          `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, purchase_id, author_id)
           SELECT $1, w.id, 'PURCHASE', $2, $3, $4 FROM creditos.wallets w WHERE w.organization_id = $5`,
          [entryId, amount, purchaseId, buyer, walletOrg]
        )
        .catch((e) => e);
    expect((await insert(pending.id, 10, org, id('g1'))).code).toBe('23000');

    const approved = await purchases.create(draft(org));
    await pool.query(
      `UPDATE creditos.purchases SET status = 'APPROVED', confirmation_method = 'SELF_DECLARED', resolved_at = now() WHERE id = $1`,
      [approved.id]
    );
    expect((await insert(approved.id, 11, org, id('g2'))).code).toBe('23000');
    expect((await insert(approved.id, 10, other, id('g3'))).code).toBe('23000');
    // Sem purchase_id: o banco recusa (a guarda do extrato ou o CHECK, o que vier primeiro)
    const semCompra = await pool
      .query(
        `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, author_id)
         SELECT $1, w.id, 'PURCHASE', 10, $2 FROM creditos.wallets w WHERE w.organization_id = $3`,
        [id('g4'), buyer, org]
      )
      .catch((e) => e);
    expect(semCompra.code).toMatch(/23000|23514/);
  });

  it('transições condicionais: cancelar depois de aprovar não muda nada; confirmar depois de cancelar é 409', async () => {
    const org = freshOrg();
    const a = await purchases.create(draft(org));
    await wallets.creditPurchase({ organizationId: org, purchaseId: a.id, confirmedBy: buyer, now: new Date() });
    expect(await purchases.cancelIfPending(org, a.id, buyer, new Date())).toBeNull();

    const b = await purchases.create(draft(org));
    expect((await purchases.cancelIfPending(org, b.id, buyer, new Date()))!.status).toBe('CANCELLED');
    const err = await wallets.creditPurchase({ organizationId: org, purchaseId: b.id, confirmedBy: buyer, now: new Date() }).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseNotPendingError);
    expect(await wallets.getBalance(org)).toBe(10);
  });

  it('compra vencida não é confirmada; outra organização não acha a compra', async () => {
    const org = freshOrg();
    const p = await purchases.create(draft(org, { expiresAt: new Date(Date.now() - 60_000) }));
    expect(await wallets.creditPurchase({ organizationId: org, purchaseId: p.id, confirmedBy: buyer, now: new Date() }).catch((e) => e)).toBeInstanceOf(
      PurchaseExpiredError
    );
    expect(
      await wallets.creditPurchase({ organizationId: freshOrg(), purchaseId: p.id, confirmedBy: buyer, now: new Date() }).catch((e) => e)
    ).toBeInstanceOf(PurchaseNotFoundError);
    expect(await purchases.findById(freshOrg(), p.id)).toBeNull();
    // Nenhuma carteira ficou criada pelas tentativas recusadas
    expect(await wallets.getBalance(org)).toBe(0);
  });

  it('expiração e retenção (P5): telefone e endereço somem das não aprovadas antigas; CPF e aprovadas ficam', async () => {
    const org = freshOrg();
    const vencida = await purchases.create(draft(org, { expiresAt: new Date(Date.now() - 60_000) }));
    const aprovada = await purchases.create(draft(org));
    await wallets.creditPurchase({ organizationId: org, purchaseId: aprovada.id, confirmedBy: buyer, now: new Date() });

    expect(await purchases.expireOverdue(new Date())).toBeGreaterThanOrEqual(1);
    expect((await purchases.findById(org, vencida.id))!.status).toBe('EXPIRED');

    await purchases.purgeBillingOfUnpaid(new Date(Date.now() + 60_000));
    expect((await purchases.findById(org, vencida.id))!.billing).toMatchObject({ phone: null, street: null, state: null, cpf: '52998224725' });
    expect((await purchases.findById(org, aprovada.id))!.billing.phone).toBe('71987654321');
  });

  it('o que foi comprado não muda e a compra não é apagada', async () => {
    const org = freshOrg();
    const p = await purchases.create(draft(org));
    expect((await pool.query('UPDATE creditos.purchases SET credits = 999, total_cents = 499500 WHERE id = $1', [p.id]).catch((e) => e)).code).toBe('23000');
    expect((await pool.query('DELETE FROM creditos.purchases WHERE id = $1', [p.id]).catch((e) => e)).code).toBe('23000');
    expect((await pool.query("UPDATE creditos.purchases SET billing_phone = '71999999999' WHERE id = $1", [p.id]).catch((e) => e)).code).toBe('23000');
    expect(
      (await pool.query('UPDATE creditos.purchases SET total_cents = 1 WHERE id = $1', [p.id]).catch((e) => e)).code
    ).toMatch(/23000|23514/);
  });
});
