import { describe, expect, it, vi } from 'vitest';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from '../../src/modules/reports/usecases/GenerateRecordZipUseCase';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { EvidenceRecord, EvidenceRecordProps } from '../../src/modules/records/domain/EvidenceRecord';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IStorageProvider } from '../../src/modules/records/domain/IStorageProvider';
import { IZipPackager, ZipEntry } from '../../src/modules/reports/domain/IZipPackager';

/** D116-D118: o nível de integridade e o modo de coleta no PDF e no ZIP. */

const hasher = new Sha256IntegrityHasher();

function pdfLines(buffer: Buffer): string {
  return [...buffer.toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\([\\()])/g, '$1')).join('\n');
}

function setup(props: Partial<EvidenceRecordProps>) {
  const evidence = Buffer.from('EVIDENCIA');
  const record = new EvidenceRecord({
    id: 'rec-1',
    organizationId: 'org-1',
    userId: 'user-1',
    targetUrl: 'https://github.com/',
    title: 'Prova',
    status: 'COMPLETED',
    captureType: 'SCREENSHOT',
    filePath: 'evidence_rec-1.bin',
    sha256Hash: hasher.calculateHash(evidence),
    ...props,
  } as EvidenceRecordProps);
  const repo = { findAccessible: vi.fn(async () => ({ record, access: 'OWNER' as const })) } as unknown as IRecordRepository;
  const storage: IStorageProvider = { save: vi.fn(), read: vi.fn(async () => evidence), exists: vi.fn(async () => true) };
  const users = { findUserName: vi.fn(async () => 'Ana'), findUserProfile: vi.fn(async () => ({ name: 'Ana', cpf: '12345678901' })) };
  const report = new GenerateRecordReportUseCase(repo, storage, hasher, users, new SimplePdfReportGenerator());
  return { record, repo, storage, report };
}
const actor = { userId: 'user-1', organizationId: 'org-1' };

describe('selo de integridade no relatório PDF (D116)', () => {
  it('alta: selo e explicação no topo e na seção da coleta', async () => {
    const { report } = setup({ integrityLevel: 'HIGH', serverIp: '1.2.3.4', metadata: { capture: { httpStatus: 200 } } });
    const lines = pdfLines((await report.execute('rec-1', actor)).buffer);
    expect(lines).toContain('NIVEL DE INTEGRIDADE: ALTA');
    expect(lines).toContain('Nivel de Integridade: Alta (coleta feita pelo servidor do Veridit)');
  });

  it('baixa, quadro de tela enviado: momento declarado, sem duração nem IP de servidor', async () => {
    const { report } = setup({
      integrityLevel: 'LOW',
      capturedAt: new Date('2026-12-15T12:00:00.000Z'),
      finishedAt: new Date('2026-12-15T12:01:00.000Z'),
      metadata: { capture: { source: 'CLIENT_UPLOAD', uploadedFromIp: '177.1.2.3' } },
    });
    const lines = pdfLines((await report.execute('rec-1', actor)).buffer);
    expect(lines).toContain('NIVEL DE INTEGRIDADE: BAIXA');
    expect(lines).toContain('Momento da Captura (UTC, declarado): 2026-12-15T12:00:00.000Z');
    expect(lines).toContain('IP do Envio (cliente): 177.1.2.3');
    expect(lines).not.toContain('IP do Servidor de Coleta');
    expect(lines).not.toContain('Duracao');
  });

  it('alta, navegador remoto: período da gravação medido pelo servidor e endereços visitados', async () => {
    const { report } = setup({
      captureType: 'VIDEO',
      integrityLevel: 'HIGH',
      serverIp: '140.82.112.3',
      capturedAt: new Date('2026-12-15T12:00:00.000Z'),
      startedAt: new Date('2026-12-15T11:59:58.000Z'),
      finishedAt: new Date('2026-12-15T12:00:33.000Z'),
      metadata: { capture: { source: 'REMOTE_BROWSER', httpStatus: 200, durationMs: 30_000, visitedUrlCount: 3, finalUrl: 'https://github.com/x' } },
    });
    const lines = pdfLines((await report.execute('rec-1', actor)).buffer);
    expect(lines).toContain('Modo de Coleta: navegador remoto do Veridit (gravado pelo servidor)');
    expect(lines).toContain('Inicio da Gravacao (UTC, servidor): 2026-12-15T12:00:00.000Z');
    expect(lines).toContain('Fim da Gravacao (UTC, servidor): 2026-12-15T12:00:30.000Z');
    expect(lines).toContain('Duracao da Gravacao: 30.00 segundos');
    expect(lines).toContain('Enderecos Visitados (lista no manifesto): 3');
    expect(lines).toContain('IP de Destino da Primeira Pagina: 140.82.112.3');
  });
});

describe('nível de integridade no ZIP (D116)', () => {
  it('o pacote leva NIVEL_DE_INTEGRIDADE.txt com o nível e a explicação', async () => {
    const { repo, storage, report } = setup({ integrityLevel: 'LOW', metadata: { capture: { source: 'CLIENT_UPLOAD' } } });
    const packed: ZipEntry[][] = [];
    const packager: IZipPackager = {
      pack: vi.fn(async (entries: ZipEntry[]) => {
        packed.push(entries);
        return Buffer.from('zip');
      }),
    };
    await new GenerateRecordZipUseCase(repo, storage, report, packager).execute('rec-1', actor);
    const entry = packed[0].find((e) => e.name === 'NIVEL_DE_INTEGRIDADE.txt');
    expect(entry).toBeDefined();
    const text = Buffer.from(entry!.content).toString('utf8');
    expect(text).toMatch(/^Baixa integridade/);
    expect(text).toContain('declarados por ele');
  });
});
