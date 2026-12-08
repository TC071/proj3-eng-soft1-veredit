import { IRecordRepository } from '../domain/IRecordRepository';
import { IEvidenceShareRepository } from '../domain/IEvidenceShareRepository';
import { IOrganizationDirectory } from '../domain/IOrganizationDirectory';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordActor } from '../domain/RecordActor';
import { RecordShareView } from './ShareRecordUseCase';

/**
 * E-08 (N2, ADR 11): lista os compartilhamentos ativos de um registro (apenas para quem o capturou).
 */
export class ListRecordSharesUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly shareRepository: IEvidenceShareRepository,
    private readonly organizationDirectory: IOrganizationDirectory
  ) {}

  public async execute(recordId: string, actor: RecordActor): Promise<RecordShareView[]> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    if (!accessible) throw new RecordNotFoundError();
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('gerenciar compartilhamentos de');

    const shares = await this.shareRepository.listActiveByRecord(accessible.record.id);
    const userIds = shares
      .map((s) => s.sharedWithUserId)
      .filter((id): id is string => id !== null);
    const names = await this.organizationDirectory.findUserNames(userIds);

    return shares.map((share) => ({
      id: share.id,
      recordId: share.recordId,
      sharedWithUserId: share.sharedWithUserId,
      sharedWithUser: share.sharedWithUserId
        ? { id: share.sharedWithUserId, name: names.get(share.sharedWithUserId) ?? null }
        : null,
      sharedBy: share.sharedBy,
      createdAt: share.createdAt,
    }));
  }
}
