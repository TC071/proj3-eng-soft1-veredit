import { describe, expect, it, vi } from 'vitest';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { ReportIntegrityError, ReportUnavailableError } from '../../src/modules/reports/domain/ReportData';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { IUserDirectory } from '../../src/modules/records/domain/IUserDirectory';

/** Texto das linhas do PDF (operadores `(...) Tj`), sem o escape de parênteses e barras. */
function pdfLines(buffer: Buffer): string {
  const text = buffer.toString('latin1');
  return [...text.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)]
    .map((m) => m[1].replace(/\\([\\()])/g, '$1'))
    .join('\n');
}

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
    // SCREENSHOT continua com os rótulos do servidor de coleta
    const lines = pdfLines(report.buffer);
    expect(lines).toContain('IP do Servidor de Coleta: 200.128.0.10');
    expect(lines).toContain('Inicio da Coleta (UTC): 2026-12-10T15:00:00.000Z');
    expect(lines).toContain('Duracao: 4.50 segundos');
    expect(lines).not.toContain('Modo de Coleta');
  });

  it('D98: vídeo enviado pelo cliente sai com IP do envio e início/fim/duração da gravação declarada', async () => {
    const hasher = new Sha256IntegrityHasher();
    const evidenceBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
    const record = new EvidenceRecord({
      id: 'rec-video-1',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br/noticia',
      title: 'Gravação',
      status: 'COMPLETED',
      captureType: 'VIDEO',
      filePath: 'evidence_rec-video-1.webm',
      sha256Hash: hasher.calculateHash(evidenceBytes),
      // D100: server_ip nulo; o processamento do envio levou milissegundos
      startedAt: new Date('2026-12-10T15:05:00.000Z'),
      finishedAt: new Date('2026-12-10T15:05:00.040Z'),
      capturedAt: new Date('2026-12-10T15:02:30.000Z'),
      metadata: { capture: { source: 'CLIENT_UPLOAD', uploadedFromIp: '203.0.113.7', durationMs: 120_000 } },
    });
    const repo = { findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })) } as unknown as IRecordRepository;
    const storage: IStorageProvider = {
      save: vi.fn(),
      read: vi.fn(async () => evidenceBytes),
      exists: vi.fn(async () => true),
    };
    const useCase = new GenerateRecordReportUseCase(
      repo,
      storage,
      hasher,
      { findUserName: vi.fn(async () => 'Ana') },
      new SimplePdfReportGenerator()
    );

    const pdfText = pdfLines((await useCase.execute('rec-video-1', { userId: 'user-1', organizationId: 'org-1' })).buffer);

    expect(pdfText).toContain('Modo de Coleta: cliente (nao neutro), gravado no navegador do usuario');
    expect(pdfText).toContain('URL Declarada (nao verificada): https://ufba.br/noticia');
    expect(pdfText).toContain('IP do Envio (cliente): 203.0.113.7');
    expect(pdfText).toContain('Inicio da Gravacao (UTC, declarado): 2026-12-10T15:02:30.000Z');
    expect(pdfText).toContain('Fim da Gravacao (UTC, declarado): 2026-12-10T15:04:30.000Z');
    expect(pdfText).toContain('Duracao da Gravacao (declarada): 120.00 segundos');
    expect(pdfText).toContain('Recebimento do Envio (UTC, servidor): 2026-12-10T15:05:00.040Z');
    // nada do regime do servidor: nem o rótulo, nem a "duração" do processamento
    expect(pdfText).not.toContain('IP do Servidor de Coleta');
    expect(pdfText).not.toContain('0.04 segundos');
    // a página única ainda comporta a seção de integridade inteira
    expect(pdfText).toContain(record.sha256Hash!);
    expect(pdfText).toContain('Integridade verificada automaticamente');
  });

  it('D98: envio do cliente sem duração guardada mostra fim e duração como não informados', async () => {
    const hasher = new Sha256IntegrityHasher();
    const evidenceBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
    const record = new EvidenceRecord({
      id: 'rec-video-2',
      organizationId: 'org-1',
      userId: 'user-1',
      targetUrl: 'https://ufba.br',
      title: 'Gravação antiga',
      status: 'COMPLETED',
      captureType: 'VIDEO',
      filePath: 'v.webm',
      sha256Hash: hasher.calculateHash(evidenceBytes),
      serverIp: '203.0.113.9',
      capturedAt: new Date('2026-12-10T15:02:30.000Z'),
      metadata: { capture: { source: 'CLIENT_UPLOAD' } },
    });
    const repo = { findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })) } as unknown as IRecordRepository;
    const storage: IStorageProvider = { save: vi.fn(), read: vi.fn(async () => evidenceBytes), exists: vi.fn(async () => true) };
    const useCase = new GenerateRecordReportUseCase(repo, storage, hasher, { findUserName: vi.fn(async () => 'Ana') }, new SimplePdfReportGenerator());

    const pdfText = pdfLines((await useCase.execute('rec-video-2', { userId: 'user-1', organizationId: 'org-1' })).buffer);

    expect(pdfText).toContain('IP do Envio (cliente): Nao informado');
    expect(pdfText).toContain('Fim da Gravacao (UTC, declarado): Nao informado');
    expect(pdfText).toContain('Duracao da Gravacao (declarada): Nao informada');
    // um IP em server_ip de um envio antigo não é exibido como servidor de coleta
    expect(pdfText).not.toContain('203.0.113.9');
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
