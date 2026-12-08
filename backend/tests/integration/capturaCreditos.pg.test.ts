import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresRecordRepository } from '../../src/modules/records/infra/PostgresRecordRepository';
import { PostgresWalletRepository } from '../../src/modules/credits/infra/PostgresWalletRepository';
import { CreditsWalletAdapter } from '../../src/modules/records/infra/CreditsWalletAdapter';
import { LocalStorageProvider } from '../../src/modules/records/infra/LocalStorageProvider';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { InsufficientCaptureCreditsError } from '../../src/modules/records/domain/ICreditWallet';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { ICaptureStrategy } from '../../src/modules/records/domain/ICaptureStrategy';

/**
 * E-07 (C10, ADR 3): captura integrada à carteira no PostgreSQL de verdade.
 * Aceite da sprint: saldo antes - saldo depois = 1 numa captura concluída, e 0 numa falha.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('captura integrada à carteira no PostgreSQL (integração, E-07)', () => {
  let pool: Pool;
  let storageDir: string;
  let records: PostgresRecordRepository;
  let wallets: PostgresWalletRepository;
  let creditWallet: CreditsWalletAdapter;

  const id = (n: string) => `e0700000-0000-4000-8000-${n.padStart(12, '0')}`;
  const orgId = id('1');
  const userId = id('a');
  const actor = { userId, organizationId: orgId };

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = $1)',
        [orgId]
      );
      await client.query('DELETE FROM creditos.wallets WHERE organization_id = $1', [orgId]);
      await client.query('DELETE FROM registros.evidence_records WHERE organization_id = $1', [orgId]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  function useCase(httpStatus: number): CaptureEvidenceUseCase {
    const strategy: ICaptureStrategy = {
      capture: async () => ({
        buffer: Buffer.from(`png-${httpStatus}`),
        serverIp: '93.184.216.34',
        httpHeaders: { 'content-type': 'text/html' },
        capturedAt: new Date(),
        mimeType: 'image/png',
        httpStatus,
        httpStatusText: httpStatus === 200 ? 'OK' : 'Not Found',
        finalUrl: 'https://exemplo.com',
        browser: { userAgent: 'HeadlessChrome' },
        requestHeaders: {},
      }),
    };
    return new CaptureEvidenceUseCase(
      records,
      new CaptureStrategyRegistry({ SCREENSHOT: strategy }),
      new Sha256IntegrityHasher(),
      new LocalStorageProvider(storageDir),
      { assertAllowed: async () => {} },
      creditWallet,
      1
    );
  }

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    storageDir = await mkdtemp(path.join(tmpdir(), 'veridit-e07-'));
    records = new PostgresRecordRepository(pool);
    wallets = new PostgresWalletRepository(pool);
    creditWallet = new CreditsWalletAdapter(wallets);
    await cleanup();
  });

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
    await rm(storageDir, { recursive: true, force: true });
  });

  it('sem saldo recusa, após concessão estorna na falha e confirma na conclusão (saldo antes - depois = 1)', async () => {
    const rec = new EvidenceRecord({
      id: id('r1'),
      userId,
      organizationId: orgId,
      targetUrl: 'https://exemplo.com',
      status: 'PENDING',
      captureType: 'SCREENSHOT',
      title: 'Ciclo de créditos',
    });
    await records.save(rec);

    // 1. Sem saldo -> InsufficientCaptureCreditsError, registro fica FAILED (pode tentar de novo)
    await expect(useCase(200).execute({ recordId: rec.id, ...actor })).rejects.toBeInstanceOf(
      InsufficientCaptureCreditsError
    );
    expect((await records.findById(rec.id))?.status).toBe('FAILED');
    expect(await wallets.getBalance(orgId)).toBe(0);

    // 2. Concede 2 créditos; captura com HTTP 404 -> estorno automático (saldo volta para 2)
    await wallets.grant(orgId, 2, userId, 'Saldo inicial');
    await expect(useCase(404).execute({ recordId: rec.id, ...actor })).rejects.toBeInstanceOf(CaptureFailedError);
    expect((await records.findById(rec.id))?.status).toBe('FAILED');
    expect(await wallets.getBalance(orgId)).toBe(2);

    // 3. Nova tentativa com HTTP 200 -> conclui e consome exatamente 1 crédito
    const completed = await useCase(200).execute({ recordId: rec.id, ...actor });
    expect(completed.status).toBe('COMPLETED');
    expect(await wallets.getBalance(orgId)).toBe(1);

    const { entries } = await wallets.listEntries(orgId, { limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(['CONFIRM', 'RESERVE', 'REFUND', 'RESERVE', 'GRANT']);
  });

  it('retomada de captura abandonada reaproveita a reserva aberta e não cobra duas vezes', async () => {
    await wallets.grant(orgId, 1, userId, 'Um crédito');
    const rec = new EvidenceRecord({
      id: id('r2'),
      userId,
      organizationId: orgId,
      targetUrl: 'https://exemplo.com',
      status: 'PENDING',
      captureType: 'SCREENSHOT',
      title: 'Abandonada',
    });
    await records.save(rec);

    // Simula queda no meio: registro em CAPTURING há 15 minutos e reserva já aberta
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    await records.claimForCapture(rec.id, fifteenMinutesAgo, new Date(0));
    await wallets.reserve(orgId, rec.id, 1, userId);
    expect(await wallets.getBalance(orgId)).toBe(0);

    const completed = await useCase(200).execute({ recordId: rec.id, ...actor });
    expect(completed.status).toBe('COMPLETED');
    expect(await wallets.getBalance(orgId)).toBe(0);

    const { entries } = await wallets.listEntries(orgId, { limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(['CONFIRM', 'RESERVE', 'GRANT']);
  });
});
