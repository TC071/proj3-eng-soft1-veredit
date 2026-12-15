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
import { InMemoryRemoteSessionRegistry } from '../../src/modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { EvidenceCaptureCycle } from '../../src/modules/records/domain/EvidenceCaptureCycle';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { readManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { WrongIntegrityLevelError } from '../../src/modules/records/domain/IntegrityLevel';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { IngestUploadedVideoUseCase } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { IngestUploadedScreenshotUseCase } from '../../src/modules/records/usecases/IngestUploadedScreenshotUseCase';
import { OpenRemoteSessionUseCase } from '../../src/modules/records/usecases/remote/OpenRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from '../../src/modules/records/usecases/remote/StartRemoteRecordingUseCase';
import { CompleteRemoteRecordingUseCase } from '../../src/modules/records/usecases/remote/CompleteRemoteRecordingUseCase';
import { CloseRemoteSessionUseCase } from '../../src/modules/records/usecases/remote/CloseRemoteSessionUseCase';
import { RemoteSessionTerminator } from '../../src/modules/records/usecases/remote/RemoteSessionTerminator';
import { fakeSession } from '../records/remote/fakes';

/**
 * D116-D119: as quatro combinações de tipo e nível no PostgreSQL de verdade, com a carteira da
 * organização (1 crédito em cada uma, reserva → confirmação ou estorno). Puppeteer, ffmpeg e o
 * navegador do usuário entram por dublês; banco, carteira, storage e hash são os reais.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('quatro combinações de integridade com carteira no PostgreSQL (integração, D116)', () => {
  let pool: Pool;
  let storageDir: string;
  let records: PostgresRecordRepository;
  let wallets: PostgresWalletRepository;
  let storage: LocalStorageProvider;
  let cycle: EvidenceCaptureCycle;

  const id = (n: string) => `d1190000-0000-4000-8000-${n.padStart(12, '0')}`;
  const org = id('1');
  const user = id('a');
  const actor = { userId: user, organizationId: org };
  const hasher = new Sha256IntegrityHasher();
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-de-integracao')]);
  const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('webm-de-integracao'.repeat(500))]);
  const policy = { assertAllowed: async () => {}, isBlockedAddress: () => false };

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        'DELETE FROM creditos.ledger_entries WHERE wallet_id IN (SELECT id FROM creditos.wallets WHERE organization_id = $1)',
        [org]
      );
      await client.query('DELETE FROM creditos.wallets WHERE organization_id = $1', [org]);
      await client.query('DELETE FROM registros.evidence_records WHERE organization_id = $1', [org]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function newRecord(n: string, captureType: 'SCREENSHOT' | 'VIDEO', integrityLevel: 'HIGH' | 'LOW') {
    const record = new EvidenceRecord({
      id: id(n),
      userId: user,
      organizationId: org,
      targetUrl: 'https://github.com/',
      status: 'PENDING',
      captureType,
      integrityLevel,
      title: `${captureType} ${integrityLevel}`,
      // a janela de data declarada (D99) começa na criação do registro
      createdAt: new Date(Date.now() - 5 * 60_000),
    });
    await records.save(record);
    return record;
  }

  async function expectCharged(recordId: string, balance: number, types: string[]) {
    expect(await wallets.getBalance(org)).toBe(balance);
    const { entries } = await wallets.listEntries(org, { limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(types);
    const stored = (await records.findById(recordId))!;
    return stored;
  }

  async function storedManifest(record: EvidenceRecord) {
    const info = readManifestInfo(record)!;
    const bytes = await readFile(path.join(storageDir, path.basename(info.filePath)));
    expect(hasher.calculateHash(bytes)).toBe(info.sha256);
    return JSON.parse(bytes.toString('utf8'));
  }

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    storageDir = await mkdtemp(path.join(tmpdir(), 'veridit-d119-'));
    records = new PostgresRecordRepository(pool);
    wallets = new PostgresWalletRepository(pool);
    storage = new LocalStorageProvider(storageDir);
    cycle = new EvidenceCaptureCycle(records, new CreditsWalletAdapter(wallets), 1);
    await cleanup();
  });

  beforeEach(async () => {
    await cleanup();
    await wallets.grant(org, 5, user, 'Saldo de teste');
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
    await rm(storageDir, { recursive: true, force: true });
  });

  it('tela em alta (/capture): servidor captura, manifesto SERVER_CAPTURE, 1 crédito', async () => {
    const rec = await newRecord('r1', 'SCREENSHOT', 'HIGH');
    const strategy = {
      capture: async () => ({
        buffer: PNG,
        mimeType: 'image/png',
        capturedAt: new Date(),
        serverIp: '140.82.112.3',
        httpStatus: 200,
        finalUrl: 'https://github.com/',
      }),
    };
    const useCase = new CaptureEvidenceUseCase(
      records,
      new CaptureStrategyRegistry({ SCREENSHOT: strategy }),
      hasher,
      storage,
      policy,
      new CreditsWalletAdapter(wallets),
      1
    );
    await useCase.execute({ recordId: rec.id, ...actor });
    const stored = await expectCharged(rec.id, 4, ['CONFIRM', 'RESERVE', 'GRANT']);
    expect(stored).toMatchObject({ status: 'COMPLETED', integrityLevel: 'HIGH', serverIp: '140.82.112.3' });
    expect(await storedManifest(stored)).toMatchObject({ source: 'SERVER_CAPTURE', integrityLevel: 'HIGH' });
  });

  it('tela em baixa (/upload-screenshot): PNG enviado, manifesto CLIENT_UPLOAD, 1 crédito', async () => {
    const rec = await newRecord('r2', 'SCREENSHOT', 'LOW');
    const useCase = new IngestUploadedScreenshotUseCase(cycle, records, hasher, storage);
    await useCase.execute({
      recordId: rec.id,
      ...actor,
      buffer: PNG,
      mimeType: 'image/png',
      capturedAtUtc: new Date(Date.now() - 30_000),
      clientUserAgent: 'Mozilla/5.0 (integração)',
      clientIp: '203.0.113.9',
    });
    const stored = await expectCharged(rec.id, 4, ['CONFIRM', 'RESERVE', 'GRANT']);
    expect(stored).toMatchObject({ status: 'COMPLETED', integrityLevel: 'LOW', serverIp: undefined });
    expect(await storedManifest(stored)).toMatchObject({
      source: 'CLIENT_UPLOAD',
      integrityLevel: 'LOW',
      captureType: 'SCREENSHOT',
      uploadedFromIp: '203.0.113.9',
    });
  });

  it('vídeo em baixa (/upload): WebM enviado, manifesto CLIENT_UPLOAD, 1 crédito', async () => {
    const rec = await newRecord('r3', 'VIDEO', 'LOW');
    const useCase = new IngestUploadedVideoUseCase(records, hasher, storage, new CreditsWalletAdapter(wallets), 1);
    await useCase.execute({
      recordId: rec.id,
      ...actor,
      buffer: WEBM,
      mimeType: 'video/webm',
      sizeBytes: WEBM.length,
      declaredDurationMs: 20_000,
      recordedAtUtc: new Date(Date.now() - 60_000),
      clientUserAgent: 'Mozilla/5.0 (integração)',
      clientIp: '203.0.113.9',
    });
    const stored = await expectCharged(rec.id, 4, ['CONFIRM', 'RESERVE', 'GRANT']);
    expect(stored).toMatchObject({ status: 'COMPLETED', integrityLevel: 'LOW' });
    expect(await storedManifest(stored)).toMatchObject({ source: 'CLIENT_UPLOAD', integrityLevel: 'LOW', captureType: 'VIDEO' });
  });

  it('vídeo em alta (navegador remoto): Gravar reserva, Parar conclui com REMOTE_BROWSER, 1 crédito', async () => {
    const rec = await newRecord('r4', 'VIDEO', 'HIGH');
    const registry = new InMemoryRemoteSessionRegistry();
    const terminator = new RemoteSessionTerminator(cycle);
    const session = fakeSession('https://github.com/');
    session.video = WEBM;
    const open = new OpenRemoteSessionUseCase(registry, { launch: async () => session }, policy, cycle, terminator);
    await open.execute({ ...actor, recordId: rec.id });
    await new StartRemoteRecordingUseCase(registry, cycle).execute(actor);
    // durante a gravação o crédito está reservado e o registro travado
    expect(await wallets.getBalance(org)).toBe(4);
    expect((await records.findById(rec.id))!.status).toBe('CAPTURING');

    await new CompleteRemoteRecordingUseCase(registry, cycle, records, hasher, storage, terminator).execute(actor);
    const stored = await expectCharged(rec.id, 4, ['CONFIRM', 'RESERVE', 'GRANT']);
    expect(stored).toMatchObject({ status: 'COMPLETED', integrityLevel: 'HIGH', serverIp: '93.184.216.34' });
    expect(hasher.calculateHash(await readFile(path.join(storageDir, path.basename(stored.filePath!))))).toBe(stored.sha256Hash);
    const manifest = await storedManifest(stored);
    expect(manifest).toMatchObject({ source: 'REMOTE_BROWSER', integrityLevel: 'HIGH', httpStatus: 200 });
    expect(manifest.visitedUrls).toHaveLength(2);
    expect(session.isClosed()).toBe(true);
  });

  it('vídeo em alta cancelado durante a gravação: estorno e registro FAILED, pode gravar de novo', async () => {
    const rec = await newRecord('r5', 'VIDEO', 'HIGH');
    const registry = new InMemoryRemoteSessionRegistry();
    const terminator = new RemoteSessionTerminator(cycle);
    const open = new OpenRemoteSessionUseCase(registry, { launch: async () => fakeSession() }, policy, cycle, terminator);
    await open.execute({ ...actor, recordId: rec.id });
    await new StartRemoteRecordingUseCase(registry, cycle).execute(actor);
    await new CloseRemoteSessionUseCase(registry, terminator).execute(actor);
    const stored = await expectCharged(rec.id, 5, ['REFUND', 'RESERVE', 'GRANT']);
    expect(stored.status).toBe('FAILED');
  });

  it('combinação errada é recusada antes de travar ou reservar (nada na carteira)', async () => {
    const low = await newRecord('r6', 'SCREENSHOT', 'LOW');
    const useCase = new CaptureEvidenceUseCase(
      records,
      new CaptureStrategyRegistry({ SCREENSHOT: { capture: async () => Promise.reject(new Error('não deveria abrir')) } }),
      hasher,
      storage,
      policy,
      new CreditsWalletAdapter(wallets),
      1
    );
    await expect(useCase.execute({ recordId: low.id, ...actor })).rejects.toBeInstanceOf(WrongIntegrityLevelError);
    const stored = await expectCharged(low.id, 5, ['GRANT']);
    expect(stored.status).toBe('PENDING');
  });
});
