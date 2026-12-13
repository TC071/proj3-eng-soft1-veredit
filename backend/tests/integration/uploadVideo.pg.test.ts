import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresRecordRepository } from '../../src/modules/records/infra/PostgresRecordRepository';
import { PostgresWalletRepository } from '../../src/modules/credits/infra/PostgresWalletRepository';
import { CreditsWalletAdapter } from '../../src/modules/records/infra/CreditsWalletAdapter';
import { LocalStorageProvider } from '../../src/modules/records/infra/LocalStorageProvider';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IngestUploadedVideoUseCase } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { readManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { readCaptureInfo } from '../../src/modules/records/domain/CaptureInfo';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { ICreditWallet, InsufficientCaptureCreditsError } from '../../src/modules/records/domain/ICreditWallet';
import { RecordBusyError } from '../../src/modules/records/domain/RecordBusyError';

/**
 * D98 (REQ 09, modo cliente): upload de vídeo no PostgreSQL de verdade, com carteira por organização.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('upload de vídeo com carteira isolada no PostgreSQL (integração, D98)', () => {
  let pool: Pool;
  let storageDir: string;
  let records: PostgresRecordRepository;
  let wallets: PostgresWalletRepository;
  let useCase: IngestUploadedVideoUseCase;

  const id = (n: string) => `d9800000-0000-4000-8000-${n.padStart(12, '0')}`;
  const orgA = id('1');
  const orgB = id('2');
  const userA = id('a');
  const userB = id('b');
  const hasher = new Sha256IntegrityHasher();
  // D99: começa com a assinatura EBML do WebM
  const VIDEO = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('webm-de-integracao'.repeat(5000))]);

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      for (const org of [orgA, orgB]) {
        await client.query(
          'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = $1)',
          [org]
        );
        await client.query('DELETE FROM creditos.wallets WHERE organization_id = $1', [org]);
        await client.query('DELETE FROM registros.evidence_records WHERE organization_id = $1', [org]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const upload = (recordId: string, userId: string, organizationId: string) =>
    useCase.execute({
      recordId,
      userId,
      organizationId,
      buffer: VIDEO,
      mimeType: 'video/webm',
      sizeBytes: VIDEO.length,
      declaredDurationMs: 45_000,
      // D99: a gravação precisa caber na janela (depois da criação do registro, antes de agora)
      recordedAtUtc: new Date(Date.now() - 60_000),
      clientUserAgent: 'Mozilla/5.0 (integração)',
      clientIp: '203.0.113.7',
    });

  const newRecord = (n: string, userId: string, organizationId: string) =>
    new EvidenceRecord({
      id: id(n),
      userId,
      organizationId,
      targetUrl: 'https://exemplo.com',
      status: 'PENDING',
      captureType: 'VIDEO',
      title: `Vídeo ${n}`,
    });

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    storageDir = await mkdtemp(path.join(tmpdir(), 'veridit-d98-'));
    records = new PostgresRecordRepository(pool);
    wallets = new PostgresWalletRepository(pool);
    useCase = new IngestUploadedVideoUseCase(
      records,
      hasher,
      new LocalStorageProvider(storageDir),
      new CreditsWalletAdapter(wallets),
      1
    );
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

  it('debita 1 crédito só da organização que enviou, e a outra não enxerga o registro', async () => {
    await wallets.grant(orgA, 3, userA, 'Saldo A');
    await wallets.grant(orgB, 3, userB, 'Saldo B');
    const recA = newRecord('r1', userA, orgA);
    await records.save(recA);

    const completed = await upload(recA.id, userA, orgA);

    expect(completed.status).toBe('COMPLETED');
    expect(await wallets.getBalance(orgA)).toBe(2);
    expect(await wallets.getBalance(orgB)).toBe(3);
    const { entries } = await wallets.listEntries(orgA, { limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(['CONFIRM', 'RESERVE', 'GRANT']);

    // isolamento: a organização B não vê nem consegue enviar para o registro de A
    expect(await records.findAccessible(recA.id, { userId: userB, organizationId: orgB })).toBeNull();
    await expect(upload(recA.id, userB, orgB)).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(await wallets.getBalance(orgB)).toBe(3);
  });

  it('o hash do arquivo salvo bate com o do registro e com o do manifesto CLIENT_UPLOAD', async () => {
    await wallets.grant(orgA, 1, userA, 'Saldo A');
    const rec = newRecord('r2', userA, orgA);
    await records.save(rec);

    await upload(rec.id, userA, orgA);

    const stored = (await records.findById(rec.id))!;
    expect(stored.status).toBe('COMPLETED');
    const fileBytes = await readFile(path.join(storageDir, path.basename(stored.filePath!)));
    expect(hasher.calculateHash(fileBytes)).toBe(stored.sha256Hash);

    const manifestInfo = readManifestInfo(stored)!;
    const manifestBytes = await readFile(path.join(storageDir, path.basename(manifestInfo.filePath)));
    expect(hasher.calculateHash(manifestBytes)).toBe(manifestInfo.sha256);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    expect(manifest.source).toBe('CLIENT_UPLOAD');
    expect(manifest.evidence.sha256).toBe(stored.sha256Hash);
    expect(manifest.uploadedFromIp).toBe('203.0.113.7');

    // D100: server_ip fica NULL (não houve servidor testemunha); o IP do envio fica no metadata
    const { rows } = await pool.query('SELECT server_ip FROM registros.evidence_records WHERE id = $1', [rec.id]);
    expect(rows[0].server_ip).toBeNull();
    expect(stored.serverIp).toBeUndefined();
    expect(readCaptureInfo(stored)).toMatchObject({ source: 'CLIENT_UPLOAD', uploadedFromIp: '203.0.113.7', durationMs: 45_000 });
  });

  it('dois envios simultâneos do mesmo registro: o UPDATE da trava deixa um só passar; o outro recebe RecordBusyError sem reservar', async () => {
    await wallets.grant(orgA, 3, userA, 'Saldo A');
    const rec = newRecord('r4', userA, orgA);
    await records.save(rec);

    // carteira real, com a reserva um pouco mais lenta: o perdedor consulta o registro ainda CAPTURING
    const adapter = new CreditsWalletAdapter(wallets);
    const reserveCalls: string[] = [];
    const slowWallet: ICreditWallet = {
      reserveForCapture: async (...args) => {
        reserveCalls.push(args[1]);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return adapter.reserveForCapture(...args);
      },
      confirmReservation: (...args) => adapter.confirmReservation(...args),
      refundReservation: (...args) => adapter.refundReservation(...args),
    };
    const racing = new IngestUploadedVideoUseCase(records, hasher, new LocalStorageProvider(storageDir), slowWallet, 1);
    const send = () =>
      racing.execute({
        recordId: rec.id,
        userId: userA,
        organizationId: orgA,
        buffer: VIDEO,
        mimeType: 'video/webm',
        sizeBytes: VIDEO.length,
        declaredDurationMs: 45_000,
        recordedAtUtc: new Date(Date.now() - 60_000),
        clientUserAgent: 'Mozilla/5.0 (integração)',
        clientIp: '203.0.113.7',
      });

    const results = await Promise.allSettled([send(), send()]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(RecordBusyError);
    expect(reserveCalls).toHaveLength(1);

    // um só débito: GRANT, RESERVE e CONFIRM, sem reserva duplicada nem estorno
    expect(await wallets.getBalance(orgA)).toBe(2);
    const { entries } = await wallets.listEntries(orgA, { limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(['CONFIRM', 'RESERVE', 'GRANT']);
    expect((await records.findById(rec.id))?.status).toBe('COMPLETED');
  });

  it('sem saldo: registro fica FAILED, nada é cobrado e dá para tentar de novo depois de receber créditos', async () => {
    const rec = newRecord('r3', userA, orgA);
    await records.save(rec);

    await expect(upload(rec.id, userA, orgA)).rejects.toBeInstanceOf(InsufficientCaptureCreditsError);
    expect((await records.findById(rec.id))?.status).toBe('FAILED');
    expect(await wallets.getBalance(orgA)).toBe(0);

    await wallets.grant(orgA, 1, userA, 'Saldo A');
    const completed = await upload(rec.id, userA, orgA);
    expect(completed.status).toBe('COMPLETED');
    expect(await wallets.getBalance(orgA)).toBe(0);
  });
});
