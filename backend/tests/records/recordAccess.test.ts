import { beforeEach, describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { CreateRecordUseCase } from '../../src/modules/records/usecases/CreateRecordUseCase';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { UpdateRecordAnnotationsUseCase } from '../../src/modules/records/usecases/UpdateRecordAnnotationsUseCase';
import { GetRecordDetailsUseCase } from '../../src/modules/records/usecases/GetRecordDetailsUseCase';

class InMemoryRecordRepository implements IRecordRepository {
  records = new Map<string, EvidenceRecord>();
  async save(record: EvidenceRecord) { this.records.set(record.id, record); }
  async update(record: EvidenceRecord) { this.records.set(record.id, record); }
  async claimForCapture(): Promise<EvidenceRecord | null> { throw new Error('não deveria capturar'); }
  async findById(id: string) { return this.records.get(id) ?? null; }
  async findByUserAndOrganization(userId: string, organizationId: string) {
    return [...this.records.values()].filter((r) => r.userId === userId && r.organizationId === organizationId);
  }
  async updateAnnotations(recordId: string, annotations: { title?: string; internalReference?: string }) {
    const r = this.records.get(recordId)!;
    this.records.set(recordId, new EvidenceRecord({ ...r, ...annotations }));
    return true;
  }
}

const unused: any = new Proxy({}, { get: () => () => { throw new Error('não deveria ser chamado'); } });
const allowAll = { assertAllowed: async () => {} };

/** E-04 (D79): registros nascem na organização ativa; ação em registro de outra organização é 404. */
describe('registros na organização ativa (E-04)', () => {
  let repo: InMemoryRecordRepository;
  const ana = { userId: 'ana', organizationId: 'escritorio' };
  const anaPessoal = { userId: 'ana', organizationId: 'pessoal-ana' };

  beforeEach(async () => {
    repo = new InMemoryRecordRepository();
    await repo.save(new EvidenceRecord({
      id: 'reg-escritorio', userId: 'ana', organizationId: 'escritorio', targetUrl: 'https://exemplo.com',
      status: 'PENDING', captureType: 'SCREENSHOT', title: 'Do escritório',
    }));
  });

  it('a criação vai para a organização ativa', async () => {
    const record = await new CreateRecordUseCase(repo, allowAll).execute({
      ...anaPessoal, targetUrl: 'https://exemplo.com', title: 'Pessoal',
    });
    expect(record.organizationId).toBe('pessoal-ana');
    expect(record.userId).toBe('ana');
  });

  it('a listagem traz só os registros da organização ativa', async () => {
    expect((await repo.findByUserAndOrganization('ana', 'escritorio')).map((r) => r.id)).toEqual(['reg-escritorio']);
    expect(await repo.findByUserAndOrganization('ana', 'pessoal-ana')).toEqual([]);
  });

  it('a dona, com outra organização ativa, não captura o registro: 404 sem tocar na captura', async () => {
    const capture = new CaptureEvidenceUseCase(repo, unused, unused, unused, allowAll);
    await expect(capture.execute({ recordId: 'reg-escritorio', ...anaPessoal })).rejects.toBeInstanceOf(RecordNotFoundError);
    expect(repo.records.get('reg-escritorio')!.status).toBe('PENDING');
  });

  it('nem edita as anotações nem vê os detalhes: 404', async () => {
    const update = new UpdateRecordAnnotationsUseCase(repo);
    await expect(update.execute({ recordId: 'reg-escritorio', ...anaPessoal, title: 'Outro' })).rejects.toBeInstanceOf(
      RecordNotFoundError
    );
    expect(repo.records.get('reg-escritorio')!.title).toBe('Do escritório');

    const details = new GetRecordDetailsUseCase(repo, unused, unused, { findUserName: async () => 'Ana' });
    await expect(details.execute('reg-escritorio', anaPessoal)).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('com a organização do registro ativa, a dona edita e vê os detalhes', async () => {
    const updated = await new UpdateRecordAnnotationsUseCase(repo).execute({ recordId: 'reg-escritorio', ...ana, title: 'Novo' });
    expect(updated.title).toBe('Novo');

    const details = new GetRecordDetailsUseCase(repo, unused, unused, { findUserName: async () => 'Ana' });
    expect((await details.execute('reg-escritorio', ana)).responsibleUser).toEqual({ id: 'ana', name: 'Ana' });
  });

  it('outro usuário da mesma organização ainda não age sobre o registro (D02 até o E-05): 404', async () => {
    const update = new UpdateRecordAnnotationsUseCase(repo);
    await expect(
      update.execute({ recordId: 'reg-escritorio', userId: 'bia', organizationId: 'escritorio', title: 'X' })
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });
});
