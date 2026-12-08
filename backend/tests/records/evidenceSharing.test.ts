import { beforeEach, describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { IRecordRepository } from '../../src/modules/records/domain/IRecordRepository';
import { IEvidenceShareRepository } from '../../src/modules/records/domain/IEvidenceShareRepository';
import { IOrganizationDirectory } from '../../src/modules/records/domain/IOrganizationDirectory';
import {
  EvidenceAlreadySharedError,
  EvidenceShare,
  InvalidShareTargetError,
  ShareNotFoundError,
} from '../../src/modules/records/domain/EvidenceShare';
import { NotRecordOwnerError } from '../../src/modules/records/domain/NotRecordOwnerError';
import { RecordNotFoundError } from '../../src/modules/records/domain/RecordNotFoundError';
import { ShareRecordUseCase } from '../../src/modules/records/usecases/ShareRecordUseCase';
import { ListRecordSharesUseCase } from '../../src/modules/records/usecases/ListRecordSharesUseCase';
import { RevokeRecordShareUseCase } from '../../src/modules/records/usecases/RevokeRecordShareUseCase';
import { shareRecordSchema } from '../../src/modules/records/infra/recordsSchemas';

class InMemoryShareRepo implements IEvidenceShareRepository {
  shares: EvidenceShare[] = [];

  async create(input: {
    id: string;
    recordId: string;
    sharedWithUserId: string | null;
    sharedBy: string;
  }): Promise<EvidenceShare> {
    const dup = this.shares.some(
      (s) =>
        s.recordId === input.recordId &&
        s.revokedAt === null &&
        s.sharedWithUserId === input.sharedWithUserId
    );
    if (dup) throw new EvidenceAlreadySharedError(input.sharedWithUserId === null);
    const created: EvidenceShare = {
      id: input.id,
      recordId: input.recordId,
      sharedWithUserId: input.sharedWithUserId,
      sharedBy: input.sharedBy,
      createdAt: new Date(),
      revokedAt: null,
    };
    this.shares.push(created);
    return created;
  }

  async listActiveByRecord(recordId: string): Promise<EvidenceShare[]> {
    return this.shares.filter((s) => s.recordId === recordId && s.revokedAt === null);
  }

  async revoke(recordId: string, shareId: string): Promise<boolean> {
    const share = this.shares.find((s) => s.recordId === recordId && s.id === shareId && s.revokedAt === null);
    if (!share) return false;
    share.revokedAt = new Date();
    return true;
  }

  async revokeAllForUserInOrganization(_orgId: string, userId: string): Promise<number> {
    let count = 0;
    for (const s of this.shares) {
      if (s.sharedWithUserId === userId && s.revokedAt === null) {
        s.revokedAt = new Date();
        count++;
      }
    }
    return count;
  }
}

describe('compartilhamento explícito de evidências (E-08)', () => {
  const ana = { userId: 'ana', organizationId: 'escritorio' };
  const bia = { userId: 'bia', organizationId: 'escritorio' };
  const record = new EvidenceRecord({
    id: 'reg-1',
    userId: 'ana',
    organizationId: 'escritorio',
    targetUrl: 'https://exemplo.com',
    status: 'COMPLETED',
    captureType: 'SCREENSHOT',
    title: 'Prova',
    sha256Hash: 'a'.repeat(64),
  });

  let shareRepo: InMemoryShareRepo;
  let recordRepo: IRecordRepository;
  let orgDirectory: IOrganizationDirectory;

  beforeEach(() => {
    shareRepo = new InMemoryShareRepo();
    recordRepo = {
      save: async () => {},
      update: async () => {},
      claimForCapture: async () => null,
      findById: async (id) => (id === record.id ? record : null),
      findAccessible: async (id, actor) => {
        if (id !== record.id || actor.organizationId !== record.organizationId) return null;
        if (actor.userId === record.userId) return { record, access: 'OWNER' };
        const hasShare = shareRepo.shares.some(
          (s) =>
            s.recordId === id &&
            s.revokedAt === null &&
            (s.sharedWithUserId === actor.userId || s.sharedWithUserId === null)
        );
        return hasShare ? { record, access: 'SHARED' } : null;
      },
      listAccessible: async () => [],
      updateAnnotations: async () => true,
    };
    orgDirectory = {
      isPersonalOrganization: async (orgId) => orgId.startsWith('pessoal'),
      isOrganizationMember: async (orgId, userId) => orgId === 'escritorio' && ['ana', 'bia'].includes(userId),
      findUserNames: async (ids) => new Map(ids.map((id) => [id, id.toUpperCase()])),
    };
  });

  it('dono compartilha com membro ativo, lista e revoga sem alterar o hash', async () => {
    const shareUseCase = new ShareRecordUseCase(recordRepo, shareRepo, orgDirectory);
    const listUseCase = new ListRecordSharesUseCase(recordRepo, shareRepo, orgDirectory);
    const revokeUseCase = new RevokeRecordShareUseCase(recordRepo, shareRepo);

    const created = await shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: 'bia' });
    expect(created.sharedWithUser).toEqual({ id: 'bia', name: 'BIA' });
    expect(record.sha256Hash).toBe('a'.repeat(64));

    const active = await listUseCase.execute('reg-1', ana);
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(created.id);

    // Duplicado ativo é recusado (409)
    await expect(shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: 'bia' })).rejects.toBeInstanceOf(
      EvidenceAlreadySharedError
    );

    // Revogação remove da lista ativa, mas preserva histórico (revokedAt)
    await revokeUseCase.execute('reg-1', created.id, ana);
    expect(await listUseCase.execute('reg-1', ana)).toHaveLength(0);
    expect(shareRepo.shares[0].revokedAt).not.toBeNull();
    await expect(revokeUseCase.execute('reg-1', created.id, ana)).rejects.toBeInstanceOf(ShareNotFoundError);
  });

  it('compartilhar com toda a organização (null) funciona e bloqueia duplicado', async () => {
    const shareUseCase = new ShareRecordUseCase(recordRepo, shareRepo, orgDirectory);
    const created = await shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: null });
    expect(created.sharedWithUserId).toBeNull();
    expect(created.sharedWithUser).toBeNull();

    await expect(shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: null })).rejects.toBeInstanceOf(
      EvidenceAlreadySharedError
    );
  });

  it('recusa compartilhar com quem não é membro da organização, consigo mesmo ou na organização pessoal (D81)', async () => {
    const shareUseCase = new ShareRecordUseCase(recordRepo, shareRepo, orgDirectory);

    await expect(shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: 'ana' })).rejects.toBeInstanceOf(
      InvalidShareTargetError
    );
    await expect(
      shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: 'estranho' })
    ).rejects.toBeInstanceOf(InvalidShareTargetError);

    const personalDir: IOrganizationDirectory = { ...orgDirectory, isPersonalOrganization: async () => true };
    const personalUseCase = new ShareRecordUseCase(recordRepo, shareRepo, personalDir);
    await expect(personalUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: null })).rejects.toBeInstanceOf(
      InvalidShareTargetError
    );
  });

  it('quem recebeu o registro (SHARED) não pode recompartilhar nem revogar (D82)', async () => {
    const shareUseCase = new ShareRecordUseCase(recordRepo, shareRepo, orgDirectory);
    const listUseCase = new ListRecordSharesUseCase(recordRepo, shareRepo, orgDirectory);
    const revokeUseCase = new RevokeRecordShareUseCase(recordRepo, shareRepo);

    const created = await shareUseCase.execute({ recordId: 'reg-1', ...ana, sharedWithUserId: 'bia' });

    await expect(shareUseCase.execute({ recordId: 'reg-1', ...bia, sharedWithUserId: null })).rejects.toBeInstanceOf(
      NotRecordOwnerError
    );
    await expect(listUseCase.execute('reg-1', bia)).rejects.toBeInstanceOf(NotRecordOwnerError);
    await expect(revokeUseCase.execute('reg-1', created.id, bia)).rejects.toBeInstanceOf(NotRecordOwnerError);
  });

  it('registro de outra organização responde RecordNotFoundError', async () => {
    const shareUseCase = new ShareRecordUseCase(recordRepo, shareRepo, orgDirectory);
    await expect(
      shareUseCase.execute({ recordId: 'reg-1', userId: 'ana', organizationId: 'outra', sharedWithUserId: null })
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('shareRecordSchema aceita UUID ou null e recusa valores inválidos ou campos extras', () => {
    expect(shareRecordSchema.safeParse({ sharedWithUserId: null }).success).toBe(true);
    expect(
      shareRecordSchema.safeParse({ sharedWithUserId: '6f1c1c3e-0b1a-4b7a-9a52-1f7f2f0c2a11' }).success
    ).toBe(true);
    expect(shareRecordSchema.safeParse({ sharedWithUserId: 'nao-e-uuid' }).success).toBe(false);
    expect(shareRecordSchema.safeParse({ sharedWithUserId: null, extra: true }).success).toBe(false);
  });
});
