import { describe, expect, it, vi } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import {
  ICreditWallet,
  InsufficientCaptureCreditsError,
} from '../../src/modules/records/domain/ICreditWallet';
import { CaptureFailedError } from '../../src/modules/records/domain/CaptureFailedError';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import { RecordAlreadyCompletedError } from '../../src/modules/records/domain/RecordBusyError';
import {
  UnsupportedVideoMimeTypeError,
  VideoDurationOutOfRangeError,
  VideoTooLargeError,
  WrongCaptureTypeForUploadError,
} from '../../src/modules/records/domain/VideoUploadErrors';
import { readManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { readCaptureInfo } from '../../src/modules/records/domain/CaptureInfo';
import { IngestUploadedVideoUseCase, IngestUploadedVideoDTO } from '../../src/modules/records/usecases/IngestUploadedVideoUseCase';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';

function makeRecord(overrides: Partial<ConstructorParameters<typeof EvidenceRecord>[0]> = {}): EvidenceRecord {
  return new EvidenceRecord({
    id: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    targetUrl: 'https://exemplo.com',
    status: 'PENDING',
    captureType: 'VIDEO',
    title: 'Gravação',
    ...overrides,
  });
}

class InMemoryRepo implements IRecordRepository {
  constructor(public record: EvidenceRecord) {}
  async save(r: EvidenceRecord) { this.record = r; }
  async update(r: EvidenceRecord) { this.record = r; }
  async claimForCapture(id: string, startedAt: Date): Promise<EvidenceRecord | null> {
    if (this.record.id !== id || this.record.status === 'COMPLETED') return null;
    this.record.status = 'CAPTURING';
    this.record.startedAt = startedAt;
    this.record.finishedAt = undefined;
    return this.record;
  }
  async findById(id: string) { return this.record.id === id ? this.record : null; }
  async findAccessible(id: string, actor: { userId: string; organizationId: string }) {
    if (this.record.id !== id || this.record.organizationId !== actor.organizationId) return null;
    return { record: this.record, access: (this.record.userId === actor.userId ? 'OWNER' : 'SHARED') as 'OWNER' | 'SHARED' };
  }
  async listAccessible() { return []; }
  async updateAnnotations() { return true; }
}

function makeStorage() {
  const files = new Map<string, Buffer>();
  return {
    files,
    save: vi.fn(async (name: string, content: Buffer) => { files.set(name, content); return name; }),
    read: async (path: string) => files.get(path)!,
    exists: async (path: string) => files.has(path),
  };
}

function makeWallet(overrides: Partial<ICreditWallet> = {}): ICreditWallet {
  return {
    reserveForCapture: vi.fn(async () => 'res-1'),
    confirmReservation: vi.fn(async () => {}),
    refundReservation: vi.fn(async () => {}),
    ...overrides,
  };
}

const hasher = new Sha256IntegrityHasher();
const VIDEO = Buffer.from('webm-bytes-de-teste'.repeat(10000));

function dto(overrides: Partial<IngestUploadedVideoDTO> = {}): IngestUploadedVideoDTO {
  return {
    recordId: 'reg-1',
    userId: 'ana',
    organizationId: 'org-1',
    organizationRole: 'RECORDER',
    buffer: VIDEO,
    mimeType: 'video/webm',
    sizeBytes: VIDEO.length,
    declaredDurationMs: 30_000,
    recordedAtUtc: new Date('2026-12-08T12:00:00.000Z'),
    clientUserAgent: 'Mozilla/5.0 (teste)',
    clientIp: '203.0.113.7',
    ...overrides,
  };
}

function setup(opts: { record?: EvidenceRecord; wallet?: ICreditWallet; storage?: ReturnType<typeof makeStorage>; notifier?: any } = {}) {
  const repo = new InMemoryRepo(opts.record ?? makeRecord());
  const storage = opts.storage ?? makeStorage();
  const wallet = opts.wallet ?? makeWallet();
  const notifier = opts.notifier ?? { notifyRecordingCompleted: vi.fn(async () => {}) };
  const useCase = new IngestUploadedVideoUseCase(repo, hasher, storage, wallet, 1, notifier);
  return { repo, storage, wallet, notifier, useCase };
}

describe('IngestUploadedVideoUseCase (D98)', () => {
  it('sucesso: grava o vídeo e o manifesto CLIENT_UPLOAD, confirma o crédito e notifica', async () => {
    const { useCase, repo, storage, wallet, notifier } = setup();

    const result = await useCase.execute(dto());

    expect(result.status).toBe('COMPLETED');
    expect(wallet.reserveForCapture).toHaveBeenCalledWith('org-1', 'reg-1', 1, 'ana');
    expect(wallet.confirmReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.refundReservation).not.toHaveBeenCalled();
    expect(notifier.notifyRecordingCompleted).toHaveBeenCalledTimes(1);

    // vídeo salvo e hash confere com o arquivo
    expect(repo.record.filePath).toMatch(/^evidence_reg-1_\d+\.webm$/);
    const saved = storage.files.get(repo.record.filePath!)!;
    expect(saved.equals(VIDEO)).toBe(true);
    expect(repo.record.sha256Hash).toBe(hasher.calculateHash(VIDEO));
    expect(repo.record.serverIp).toBe('203.0.113.7');
    expect(repo.record.capturedAt?.toISOString()).toBe('2026-12-08T12:00:00.000Z');
    expect(readCaptureInfo(repo.record)?.source).toBe('CLIENT_UPLOAD');

    // manifesto variante CLIENT_UPLOAD, com o hash do vídeo; hash do manifesto confere
    const manifestInfo = readManifestInfo(repo.record)!;
    const manifestBytes = storage.files.get(manifestInfo.filePath)!;
    expect(manifestInfo.sha256).toBe(hasher.calculateHash(manifestBytes));
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    expect(manifest.source).toBe('CLIENT_UPLOAD');
    expect(manifest.evidence.sha256).toBe(repo.record.sha256Hash);
    expect(manifest.evidence.mimeType).toBe('video/webm');
    expect(manifest.evidence.sizeBytes).toBe(VIDEO.length);
    expect(manifest.uploadedFromIp).toBe('203.0.113.7');
    expect(manifest.clientUserAgent).toBe('Mozilla/5.0 (teste)');
    expect(manifest.durationMs).toBe(30_000);
    expect(manifest.declaredTargetUrl).toBe('https://exemplo.com');
    expect(manifest.uploadedAtUtc).toBeTruthy();
    for (const absent of ['serverIp', 'httpStatus', 'httpStatusText', 'finalUrl', 'requestHeaders', 'responseHeaders']) {
      expect(manifest).not.toHaveProperty(absent);
    }
  });

  it('saldo insuficiente: lança InsufficientCaptureCreditsError, registro vira FAILED e nada é gravado nem estornado', async () => {
    const wallet = makeWallet({
      reserveForCapture: vi.fn(async () => { throw new InsufficientCaptureCreditsError(1, 0); }),
    });
    const { useCase, repo, storage } = setup({ wallet });

    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(InsufficientCaptureCreditsError);

    expect(repo.record.status).toBe('FAILED');
    expect(storage.save).not.toHaveBeenCalled();
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    expect(wallet.refundReservation).not.toHaveBeenCalled();
  });

  it('mime diferente de video/webm: UnsupportedVideoMimeTypeError, sem reservar crédito', async () => {
    const { useCase, wallet, repo } = setup();
    await expect(useCase.execute(dto({ mimeType: 'video/mp4' }))).rejects.toBeInstanceOf(UnsupportedVideoMimeTypeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('PENDING');
  });

  it('tamanho acima de 50 MiB: VideoTooLargeError', async () => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ sizeBytes: 52_428_801 }))).rejects.toBeInstanceOf(VideoTooLargeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('exatamente 50 MiB declarados passa na validação de tamanho', async () => {
    const { useCase } = setup();
    const result = await useCase.execute(dto({ sizeBytes: 52_428_800 }));
    expect(result.status).toBe('COMPLETED');
  });

  it.each([120_001, 0, -5, Number.NaN])('duração %s ms fora do intervalo: VideoDurationOutOfRangeError', async (declaredDurationMs) => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ declaredDurationMs }))).rejects.toBeInstanceOf(VideoDurationOutOfRangeError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('falha no storage depois de reservar: estorna, marca FAILED e lança CaptureFailedError', async () => {
    const storage = makeStorage();
    storage.save.mockImplementation(async () => { throw new Error('disco cheio'); });
    const { useCase, repo, wallet } = setup({ storage });

    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(CaptureFailedError);

    expect(wallet.refundReservation).toHaveBeenCalledWith('org-1', 'res-1', 'ana');
    expect(wallet.confirmReservation).not.toHaveBeenCalled();
    expect(repo.record.status).toBe('FAILED');
    expect(readCaptureInfo(repo.record)?.failureReason).toContain('disco cheio');
  });

  it('registro de outra organização: RecordNotFoundError (404)', async () => {
    const { useCase, wallet } = setup();
    await expect(useCase.execute(dto({ organizationId: 'org-2' }))).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('registro compartilhado (não é o dono): NotRecordOwnerError', async () => {
    const { useCase } = setup();
    await expect(useCase.execute(dto({ userId: 'bia' }))).rejects.toBeInstanceOf(NotRecordOwnerError);
  });

  it('registro já COMPLETED: RecordAlreadyCompletedError', async () => {
    const { useCase, wallet } = setup({ record: makeRecord({ status: 'COMPLETED' }) });
    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(RecordAlreadyCompletedError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('registro SCREENSHOT: WrongCaptureTypeForUploadError', async () => {
    const { useCase, wallet } = setup({ record: makeRecord({ captureType: 'SCREENSHOT' }) });
    await expect(useCase.execute(dto())).rejects.toBeInstanceOf(WrongCaptureTypeForUploadError);
    expect(wallet.reserveForCapture).not.toHaveBeenCalled();
  });

  it('falha ao notificar por e-mail não derruba o upload', async () => {
    const notifier = { notifyRecordingCompleted: vi.fn(async () => { throw new Error('smtp fora'); }) };
    const { useCase } = setup({ notifier });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await useCase.execute(dto());
    expect(result.status).toBe('COMPLETED');
  });
});
