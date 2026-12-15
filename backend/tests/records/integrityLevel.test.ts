import { describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { defaultIntegrityLevel } from '../../src/modules/records/domain/IntegrityLevel';
import { CaptureModeCatalog, CaptureModeUnavailableError } from '../../src/modules/records/domain/CaptureModeCatalog';
import { CreateRecordUseCase } from '../../src/modules/records/usecases/CreateRecordUseCase';
import { ListCaptureModesUseCase } from '../../src/modules/records/usecases/ListCaptureModesUseCase';
import { createRecordSchema } from '../../src/modules/records/infra/recordsSchemas';

/** D116: nível de integridade do registro (alta ou baixa). */

class SavingRepo implements Partial<IRecordRepository> {
  saved: EvidenceRecord[] = [];
  async save(record: EvidenceRecord) {
    this.saved.push(record);
  }
}

const allowAll = { assertAllowed: async () => {}, isBlockedAddress: () => false };
const base = { userId: 'ana', organizationId: 'org-1', targetUrl: 'https://exemplo.com', title: 'Prova' };

describe('nível de integridade do registro (D116)', () => {
  it('sem nível informado, cada tipo fica no modo que existia antes: tela alta, vídeo baixa', () => {
    expect(defaultIntegrityLevel('SCREENSHOT')).toBe('HIGH');
    expect(defaultIntegrityLevel('VIDEO')).toBe('LOW');
    const video = new EvidenceRecord({ id: 'r', userId: 'u', organizationId: 'o', targetUrl: 'https://a.b', status: 'PENDING', captureType: 'VIDEO' });
    expect(video.integrityLevel).toBe('LOW');
  });

  it('a criação guarda o nível escolhido nas quatro combinações', async () => {
    const repo = new SavingRepo();
    const useCase = new CreateRecordUseCase(repo as unknown as IRecordRepository, allowAll);
    for (const captureType of ['SCREENSHOT', 'VIDEO'] as const) {
      for (const integrityLevel of ['HIGH', 'LOW'] as const) {
        const record = await useCase.execute({ ...base, captureType, integrityLevel });
        expect(record.captureType).toBe(captureType);
        expect(record.integrityLevel).toBe(integrityLevel);
      }
    }
    expect(repo.saved).toHaveLength(4);
  });

  it('combinação desligada no servidor é recusada antes de salvar, com o motivo', async () => {
    const repo = new SavingRepo();
    const catalog = new CaptureModeCatalog({ 'VIDEO:HIGH': 'Navegador remoto desligado.' });
    const useCase = new CreateRecordUseCase(repo as unknown as IRecordRepository, allowAll, catalog);

    await expect(useCase.execute({ ...base, captureType: 'VIDEO', integrityLevel: 'HIGH' })).rejects.toThrow(
      CaptureModeUnavailableError
    );
    expect(repo.saved).toHaveLength(0);
    // sem nível, o vídeo é baixa integridade e continua permitido
    await expect(useCase.execute({ ...base, captureType: 'VIDEO' })).resolves.toMatchObject({ integrityLevel: 'LOW' });
  });

  it('o catálogo lista as quatro combinações, com a explicação das desligadas', () => {
    const modes = new ListCaptureModesUseCase(new CaptureModeCatalog({ 'VIDEO:HIGH': 'Desligado.' })).execute();
    expect(modes).toEqual([
      { captureType: 'SCREENSHOT', integrityLevel: 'HIGH', available: true },
      { captureType: 'SCREENSHOT', integrityLevel: 'LOW', available: true },
      { captureType: 'VIDEO', integrityLevel: 'HIGH', available: false, unavailableReason: 'Desligado.' },
      { captureType: 'VIDEO', integrityLevel: 'LOW', available: true },
    ]);
  });

  it('o esquema da criação aceita HIGH e LOW e recusa outro valor', () => {
    const ok = createRecordSchema.safeParse({ targetUrl: 'https://a.b', title: 'T', integrityLevel: 'LOW' });
    expect(ok.success && ok.data.integrityLevel).toBe('LOW');
    const bad = createRecordSchema.safeParse({ targetUrl: 'https://a.b', title: 'T', integrityLevel: 'MEDIUM' });
    expect(bad.success).toBe(false);
  });
});
