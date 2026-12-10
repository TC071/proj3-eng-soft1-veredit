import { describe, expect, it, vi } from 'vitest';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { ReportIntegrityError, ReportUnavailableError } from '../../src/modules/reports/domain/ReportData';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { IUserDirectory } from '../../src/modules/records/domain/IUserDirectory';

describe('REQ 14 — Geração de relatório PDF do registro (C15, Apêndice A)', () => {
  it('gera PDF 1.4 válido com campos do Apêndice A e hashes verificados', async () => {
    const hasher = new Sha256IntegrityHasher();
    const evidenceBytes = Buffer.from('FAKE-PNG-BYTES');
    const evidenceHash = hasher.calculateHash(evidenceBytes);
    const manifestBytes = Buffer.from('{"manifestVersion":1}\n');
    const manifestHash = hasher.calculateHash(manifestBytes);

    const record = new EvidenceRecord({
      id: 'rec-pdf-1',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br/noticia',
      title: 'Publicação Oficial UFBA',
      internalReference: 'Processo 0001/2026',
      status: 'COMPLETED',
      captureType: 'SCREENSHOT',
      filePath: 'evidence_rec-pdf-1.png',
      sha256Hash: evidenceHash,
      serverIp: '200.128.0.10',
      startedAt: new Date('2026-12-10T15:00:00.000Z'),
      finishedAt: new Date('2026-12-10T15:00:04.500Z'),
      capturedAt: new Date('2026-12-10T15:00:04.500Z'),
      metadata: {
        capture: { httpStatus: 200, finalUrl: 'https://ufba.br/noticia' },
        manifest: { filePath: 'manifest_rec-pdf-1.json', sha256: manifestHash },
      },
    });

    const files = new Map<string, Buffer>([
      ['evidence_rec-pdf-1.png', evidenceBytes],
      ['manifest_rec-pdf-1.json', manifestBytes],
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
      findUserName: vi.fn(async () => 'Dra. Maria Silva'),
      findUserProfile: vi.fn(async () => ({ name: 'Dra. Maria Silva', cpf: '12345678901', oab: 'BA 12345' })),
    };

    const useCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      hasher,
      userDirectory,
      new SimplePdfReportGenerator()
    );

    const report = await useCase.execute('rec-pdf-1', { userId: 'user-1', organizationId: 'org-1' });
    expect(report.mimeType).toBe('application/pdf');
    expect(report.fileName).toBe('relatorio_rec-pdf-1.pdf');

    const pdfText = report.buffer.toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('%%EOF');
    expect(pdfText).toContain('VERIDIT');
    expect(pdfText).toContain('Dra. Maria Silva');
    expect(pdfText).toContain('123.456.789-01');
    expect(pdfText).toContain(evidenceHash);
    expect(pdfText).toContain(manifestHash);
  });

  it('recusa gerar relatório se o arquivo de evidência foi adulterado (C12, ADR 7)', async () => {
    const hasher = new Sha256IntegrityHasher();
    const record = new EvidenceRecord({
      id: 'rec-tampered',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br',
      title: 'Prova',
      status: 'COMPLETED',
      captureType: 'SCREENSHOT',
      filePath: 'evidence.png',
      sha256Hash: '0'.repeat(64),
    });

    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
    } as unknown as IRecordRepository;

    const storage: IStorageProvider = {
      save: vi.fn(),
      read: vi.fn(async () => Buffer.from('ADULTERADO')),
      exists: vi.fn(async () => true),
    };

    const userDirectory: IUserDirectory = { findUserName: vi.fn(async () => 'Ana') };
    const useCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      hasher,
      userDirectory,
      new SimplePdfReportGenerator()
    );

    await expect(
      useCase.execute('rec-tampered', { userId: 'user-1', organizationId: 'org-1' })
    ).rejects.toThrow(ReportIntegrityError);
  });

  it('recusa gerar relatório para registro ainda não concluído', async () => {
    const record = new EvidenceRecord({
      id: 'rec-pending',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br',
      title: 'Pendente',
      status: 'PENDING',
      captureType: 'SCREENSHOT',
    });

    const repo = {
      findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })),
    } as unknown as IRecordRepository;

    const storage = { save: vi.fn(), read: vi.fn(), exists: vi.fn() } as unknown as IStorageProvider;
    const useCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      new Sha256IntegrityHasher(),
      { findUserName: vi.fn() },
      new SimplePdfReportGenerator()
    );

    await expect(
      useCase.execute('rec-pending', { userId: 'user-1', organizationId: 'org-1' })
    ).rejects.toThrow(ReportUnavailableError);
  });
});
