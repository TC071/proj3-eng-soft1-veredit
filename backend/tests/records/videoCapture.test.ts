import { describe, expect, it, vi } from 'vitest';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { GetEvidenceFileUseCase } from '../../src/modules/records/usecases/GetEvidenceFileUseCase';
import { CaptureStrategyRegistry } from '../../src/modules/records/domain/ICaptureStrategyRegistry';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { createRecordSchema } from '../../src/modules/records/infra/recordsSchemas';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { ITargetUrlPolicy } from '../../src/modules/records/domain/ITargetUrlPolicy';
import { ICreditWallet } from '../../src/modules/records/domain/ICreditWallet';

describe('REQ 09 — Gravação de conteúdo em vídeo (WebM) e hash por partes', () => {
  it('createRecordSchema aceita captureType VIDEO', () => {
    const parsed = createRecordSchema.safeParse({
      targetUrl: 'https://ufba.br',
      title: 'Gravação de página institucional',
      captureType: 'VIDEO',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.captureType).toBe('VIDEO');
  });

  it('Sha256IntegrityHasher produz o mesmo hash no cálculo direto e por partes (ADR 7)', async () => {
    const hasher = new Sha256IntegrityHasher();
    const partA = Buffer.from('chunk-video-1-');
    const partB = Buffer.from('chunk-video-2');
    const full = Buffer.concat([partA, partB]);

    const direct = hasher.calculateHash(full);
    const chunked = await hasher.calculateChunkedHash([partA, partB]);
    expect(chunked).toBe(direct);
  });

  it('CaptureEvidenceUseCase grava arquivo .webm, registra manifesto video/webm e usa hash por partes', async () => {
    const record = new EvidenceRecord({
      id: 'rec-video-1',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://example.com',
      title: 'Prova em vídeo',
      status: 'PENDING',
      captureType: 'VIDEO',
      // D116: gravação pelo servidor (fallback oculto da D98) é alta integridade
      integrityLevel: 'HIGH',
    });

    const savedFiles = new Map<string, Buffer>();
    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
      claimForCapture: vi.fn(async () => {
        record.status = 'CAPTURING';
        return record;
      }),
      update: vi.fn(async () => {}),
      findById: vi.fn(async () => record),
    } as unknown as IRecordRepository;

    const storage: IStorageProvider = {
      save: vi.fn(async (name, buf) => {
        savedFiles.set(name, buf);
        return name;
      }),
      read: vi.fn(async (path) => savedFiles.get(path)!),
      exists: vi.fn(async (path) => savedFiles.has(path)),
    };

    const urlPolicy: ITargetUrlPolicy = {
      assertAllowed: vi.fn(async () => {}),
      isBlockedAddress: vi.fn(() => false),
    };

    const wallet: ICreditWallet = {
      reserveForCapture: vi.fn(async () => 'res-1'),
      confirmReservation: vi.fn(async () => {}),
      refundReservation: vi.fn(async () => {}),
    };

    const videoBuffer = Buffer.from('WEBM-BINARY-PAYLOAD-FOR-TEST');
    const videoStrategy = {
      capture: vi.fn(async () => ({
        buffer: videoBuffer,
        serverIp: '93.184.216.34',
        httpStatus: 200,
        httpStatusText: 'OK',
        finalUrl: 'https://example.com/',
        capturedAt: new Date('2026-12-10T15:00:00.000Z'),
        mimeType: 'video/webm',
      })),
    };

    const hasher = new Sha256IntegrityHasher();
    const chunkedSpy = vi.spyOn(hasher, 'calculateChunkedHash');

    const registry = new CaptureStrategyRegistry({ VIDEO: videoStrategy });
    const useCase = new CaptureEvidenceUseCase(repo, registry, hasher, storage, urlPolicy, wallet, 1);

    const completed = await useCase.execute({
      recordId: 'rec-video-1',
      userId: 'user-1',
      organizationId: 'org-1',
    });

    expect(completed.status).toBe('COMPLETED');
    expect(completed.filePath?.endsWith('.webm')).toBe(true);
    expect(chunkedSpy).toHaveBeenCalledTimes(1);
    expect(completed.sha256Hash).toBe(hasher.calculateHash(videoBuffer));

    const getFile = new GetEvidenceFileUseCase(repo, storage);
    const file = await getFile.execute('rec-video-1', { userId: 'user-1', organizationId: 'org-1' });
    expect(file.mimeType).toBe('video/webm');
    expect(file.fileName).toBe('evidence_rec-video-1.webm');
  });
});
