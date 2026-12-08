import { v4 as uuidv4 } from 'uuid';
import { IRecordRepository } from '../domain/IRecordRepository';
import { IEvidenceShareRepository } from '../domain/IEvidenceShareRepository';
import { IOrganizationDirectory } from '../domain/IOrganizationDirectory';
import { InvalidShareTargetError } from '../domain/EvidenceShare';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordActor } from '../domain/RecordActor';

export interface ShareRecordDTO extends RecordActor {
  recordId: string;
  /** ID do membro da organização, ou `null` para compartilhar com toda a organização. */
  sharedWithUserId: string | null;
}

export interface RecordShareView {
  id: string;
  recordId: string;
  sharedWithUserId: string | null;
  /** Nome do membro destinatário (`null` quando compartilhado com toda a organização). */
  sharedWithUser: { id: string; name: string | null } | null;
  sharedBy: string;
  createdAt: Date;
}

/**
 * E-08 (N2, ADR 7, ADR 11): compartilha um registro explicitamente com um membro ou com toda a organização.
 * - Só quem capturou o registro (OWNER) pode compartilhar; quem recebeu (SHARED) recebe 403 (D82).
 * - Destinatário individual precisa ser membro ativo da organização dona do registro (D81).
 * - Compartilhar não copia o arquivo nem altera o hash SHA-256 (ADR 7).
 */
export class ShareRecordUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly shareRepository: IEvidenceShareRepository,
    private readonly organizationDirectory: IOrganizationDirectory
  ) {}

  public async execute(dto: ShareRecordDTO): Promise<RecordShareView> {
    const accessible = await this.recordRepository.findAccessible(dto.recordId, dto);
    if (!accessible) throw new RecordNotFoundError();
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('compartilhar');

    if (await this.organizationDirectory.isPersonalOrganization(accessible.record.organizationId)) {
      throw new InvalidShareTargetError('A organização pessoal é só sua e não possui outros membros para compartilhar.');
    }

    if (dto.sharedWithUserId !== null) {
      if (dto.sharedWithUserId === dto.userId) {
        throw new InvalidShareTargetError('Você já é o responsável por este registro.');
      }
      const isMember = await this.organizationDirectory.isOrganizationMember(
        accessible.record.organizationId,
        dto.sharedWithUserId
      );
      if (!isMember) {
        throw new InvalidShareTargetError('Só é possível compartilhar com membros ativos desta organização.');
      }
    }

    const share = await this.shareRepository.create({
      id: uuidv4(),
      recordId: accessible.record.id,
      sharedWithUserId: dto.sharedWithUserId,
      sharedBy: dto.userId,
    });

    let sharedWithUser: { id: string; name: string | null } | null = null;
    if (share.sharedWithUserId) {
      const names = await this.organizationDirectory.findUserNames([share.sharedWithUserId]);
      sharedWithUser = {
        id: share.sharedWithUserId,
        name: names.get(share.sharedWithUserId) ?? null,
      };
    }

    return {
      id: share.id,
      recordId: share.recordId,
      sharedWithUserId: share.sharedWithUserId,
      sharedWithUser,
      sharedBy: share.sharedBy,
      createdAt: share.createdAt,
    };
  }
}
