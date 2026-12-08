import { IRecordRepository } from '../domain/IRecordRepository';
import { IEvidenceShareRepository } from '../domain/IEvidenceShareRepository';
import { ShareNotFoundError } from '../domain/EvidenceShare';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordActor } from '../domain/RecordActor';

/**
 * E-08 (N2, ADR 11): revoga um compartilhamento ativo de um registro (apenas quem capturou).
 * O registro do compartilhamento nunca é apagado — recebe `revoked_at` para auditoria.
 */
export class RevokeRecordShareUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly shareRepository: IEvidenceShareRepository
  ) {}

  public async execute(recordId: string, shareId: string, actor: RecordActor): Promise<void> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    if (!accessible) throw new RecordNotFoundError();
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('revogar compartilhamentos de');

    const revoked = await this.shareRepository.revoke(accessible.record.id, shareId);
    if (!revoked) throw new ShareNotFoundError();
  }
}
