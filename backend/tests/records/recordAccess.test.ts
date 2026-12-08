import { beforeEach, describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { AccessibleRecord, RecordActor } from '../../src/modules/records/domain/RecordActor';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import { CreateRecordUseCase } from '../../src/modules/records/usecases/CreateRecordUseCase';
import { CaptureEvidenceUseCase } from '../../src/modules/records/usecases/CaptureEvidenceUseCase';
import { UpdateRecordAnnotationsUseCase } from '../../src/modules/records/usecases/UpdateRecordAnnotationsUseCase';
import { GetRecordDetailsUseCase } from '../../src/modules/records/usecases/GetRecordDetailsUseCase';

interface Share { recordId: string; withUserId: string | null; revoked?: boolean }

/** Repositório em memória com a mesma regra de acesso da consulta do PostgreSQL (D80). */
class InMemoryRecordRepository implements IRecordRepository {
  records = new Map<string, EvidenceRecord>();
  shares: Share[] = [];
  async save(record: EvidenceRecord) { this.records.set(record.id, record); }
  async update(record: EvidenceRecord) { this.records.set(record.id, record); }
  async claimForCapture(): Promise<EvidenceRecord | null> { throw new Error('não deveria capturar'); }
  async findById(id: string) { return this.records.get(id) ?? null; }
  private access(r: EvidenceRecord, actor: RecordActor): AccessibleRecord | null {
    if (r.organizationId !== actor.organizationId) return null;
    if (r.userId === actor.userId) return { record: r, access: 'OWNER' };
    const shared = this.shares.some(
      (s) => s.recordId === r.id && !s.revoked && (s.withUserId === actor.userId || s.withUserId === null)
    );
    return shared ? { record: r, access: 'SHARED' } : null;
  }
  async findAccessible(id: string, actor: RecordActor) {
    const r = this.records.get(id);
    return r ? this.access(r, actor) : null;
  }
  async listAccessible(actor: RecordActor) {
    return [...this.records.values()].map((r) => this.access(r, actor)).filter((a): a is AccessibleRecord => a !== null);
  }
  async updateAnnotations(recordId: string, annotations: { title?: string; internalReference?: string }) {
    const r = this.records.get(recordId)!;
    this.records.set(recordId, new EvidenceRecord({ ...r, ...annotations }));
    return true;
  }
}

const unused: any = new Proxy({}, { get: () => () => { throw new Error('não deveria ser chamado'); } });
const allowAll = { assertAllowed: async () => {} };
const directory = { findUserName: async (id: string) => id.toUpperCase() };

/** E-05 (D80 a D82): quem vê e quem age sobre um registro. */
describe('acesso aos registros (E-05)', () => {
  let repo: InMemoryRecordRepository;
  const ana = { userId: 'ana', organizationId: 'escritorio' };
  const bia = { userId: 'bia', organizationId: 'escritorio' };
  const anaPessoal = { userId: 'ana', organizationId: 'pessoal-ana' };

  beforeEach(async () => {
    repo = new InMemoryRecordRepository();
    await repo.save(new EvidenceRecord({
      id: 'reg-ana', userId: 'ana', organizationId: 'escritorio', targetUrl: 'https://exemplo.com',
      status: 'PENDING', captureType: 'SCREENSHOT', title: 'Da Ana',
    }));
  });

  const details = () => new GetRecordDetailsUseCase(repo, unused, unused, directory);
  const update = () => new UpdateRecordAnnotationsUseCase(repo);
  const capture = () => new CaptureEvidenceUseCase(repo, unused, unused, unused, allowAll, unused);

  it('a criação vai para a organização ativa', async () => {
    const record = await new CreateRecordUseCase(repo, allowAll).execute({
      ...anaPessoal, targetUrl: 'https://exemplo.com', title: 'Pessoal',
    });
    expect(record.organizationId).toBe('pessoal-ana');
  });

  it('quem capturou vê e edita, com acesso OWNER', async () => {
    expect((await details().execute('reg-ana', ana)).access).toBe('OWNER');
    expect((await update().execute({ recordId: 'reg-ana', ...ana, title: 'Novo' })).title).toBe('Novo');
  });

  it('com outra organização ativa, nem quem capturou vê: 404', async () => {
    await expect(details().execute('reg-ana', anaPessoal)).rejects.toBeInstanceOf(RecordNotFoundError);
    await expect(capture().execute({ recordId: 'reg-ana', ...anaPessoal })).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('outro membro não vê o registro sem compartilhamento (ADR 11): 404 em tudo', async () => {
    await expect(details().execute('reg-ana', bia)).rejects.toBeInstanceOf(RecordNotFoundError);
    await expect(update().execute({ recordId: 'reg-ana', ...bia, title: 'X' })).rejects.toBeInstanceOf(RecordNotFoundError);
    await expect(capture().execute({ recordId: 'reg-ana', ...bia })).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  for (const withUserId of ['bia', null]) {
    it(`compartilhado com ${withUserId ?? 'a organização inteira'}: o outro membro vê (SHARED), mas não captura nem edita (403)`, async () => {
      repo.shares.push({ recordId: 'reg-ana', withUserId });
      const seen = await details().execute('reg-ana', bia);
      expect(seen.access).toBe('SHARED');
      expect(seen.responsibleUser).toEqual({ id: 'ana', name: 'ANA' });
      await expect(update().execute({ recordId: 'reg-ana', ...bia, title: 'X' })).rejects.toBeInstanceOf(NotRecordOwnerError);
      await expect(capture().execute({ recordId: 'reg-ana', ...bia })).rejects.toBeInstanceOf(NotRecordOwnerError);
      expect(repo.records.get('reg-ana')!.title).toBe('Da Ana');
    });
  }

  it('compartilhamento com outra pessoa não abre para mim; revogado não vale', async () => {
    repo.shares.push({ recordId: 'reg-ana', withUserId: 'caio' }, { recordId: 'reg-ana', withUserId: 'bia', revoked: true });
    await expect(details().execute('reg-ana', bia)).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('compartilhado com a organização não aparece para quem está com outra organização ativa', async () => {
    repo.shares.push({ recordId: 'reg-ana', withUserId: null });
    await expect(details().execute('reg-ana', { userId: 'bia', organizationId: 'pessoal-bia' })).rejects.toBeInstanceOf(
      RecordNotFoundError
    );
  });
});
