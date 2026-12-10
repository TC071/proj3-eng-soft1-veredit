import { describe, expect, it, vi } from 'vitest';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from '../../src/modules/reports/usecases/GenerateRecordZipUseCase';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { NodeZipPackager } from '../../src/modules/reports/infra/NodeZipPackager';
import { ReportIntegrityError } from '../../src/modules/reports/domain/ReportData';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { IUserDirectory } from '../../src/modules/records/domain/IUserDirectory';

describe('REQ 15 — Geração de arquivo ZIP do registro (C16)', () => {
  it('gera pacote ZIP padrão contendo evidência, manifesto e relatório PDF', async () => {
    const hasher = new Sha256IntegrityHasher();
    const evidenceBytes = Buffer.from('FAKE-PNG-EVIDENCE-DATA');
    const evidenceHash = hasher.calculateHash(evidenceBytes);
    const manifestBytes = Buffer.from('{"manifestVersion":1,"recordId":"rec-zip-1"}\n');
    const manifestHash = hasher.calculateHash(manifestBytes);

    const record = new EvidenceRecord({
      id: 'rec-zip-1',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br',
      title: 'Prova para ZIP',
      status: 'COMPLETED',
      captureType: 'SCREENSHOT',
      filePath: 'evidence_rec-zip-1.png',
      sha256Hash: evidenceHash,
      serverIp: '200.128.0.10',
      capturedAt: new Date('2026-12-10T16:00:00.000Z'),
      metadata: {
        capture: { httpStatus: 200, finalUrl: 'https://ufba.br/' },
        manifest: { filePath: 'manifest_rec-zip-1.json', sha256: manifestHash },
      },
    });

    const files = new Map<string, Buffer>([
      ['evidence_rec-zip-1.png', evidenceBytes],
      ['manifest_rec-zip-1.json', manifestBytes],
    ]);

    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
    } as unknown as IRecordRepository;

    const storage: IStorageProvider = {
      save: vi.fn(),
      read: vi.fn(async (p) => files.get(p)!),
      exists: vi.fn(async (p) => files.has(p)),
    };

    const userDirectory: IUserDirectory = {
      findUserName: vi.fn(async () => 'Dr. Pedro'),
      findUserProfile: vi.fn(async () => ({ name: 'Dr. Pedro', cpf: '99988877766' })),
    };

    const reportUseCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      hasher,
      userDirectory,
      new SimplePdfReportGenerator()
    );
    const zipUseCase = new GenerateRecordZipUseCase(repo, storage, reportUseCase, new NodeZipPackager());

    const zip = await zipUseCase.execute('rec-zip-1', { userId: 'user-1', organizationId: 'org-1' });
    expect(zip.mimeType).toBe('application/zip');
    expect(zip.fileName).toBe('registro_rec-zip-1.zip');

    // Assinatura PKZIP Local File Header (PK\x03\x04) e EOCD (PK\x05\x06)
    expect(zip.buffer.readUInt32LE(0)).toBe(0x04034b50);
    const rawText = zip.buffer.toString('latin1');
    expect(rawText).toContain('evidencia_rec-zip-1.png');
    expect(rawText).toContain('manifesto_rec-zip-1.json');
    expect(rawText).toContain('relatorio_rec-zip-1.pdf');
  });

  it('recusa gerar ZIP se a integridade da evidência estiver comprometida (ADR 7)', async () => {
    const record = new EvidenceRecord({
      id: 'rec-zip-bad',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br',
      title: 'Corrompido',
      status: 'COMPLETED',
      captureType: 'SCREENSHOT',
      filePath: 'evidence_bad.png',
      sha256Hash: 'f'.repeat(64),
    });

    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
    } as unknown as IRecordRepository;

    const storage: IStorageProvider = {
      save: vi.fn(),
      read: vi.fn(async () => Buffer.from('corrupted')),
      exists: vi.fn(async () => true),
    };

    const reportUseCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      new Sha256IntegrityHasher(),
      { findUserName: vi.fn(async () => 'Ana') },
      new SimplePdfReportGenerator()
    );
    const zipUseCase = new GenerateRecordZipUseCase(repo, storage, reportUseCase, new NodeZipPackager());

    await expect(
      zipUseCase.execute('rec-zip-bad', { userId: 'user-1', organizationId: 'org-1' })
    ).rejects.toThrow(ReportIntegrityError);
  });
});
