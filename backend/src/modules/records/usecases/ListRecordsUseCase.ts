import { IRecordRepository } from '../domain/IRecordRepository';
import { AccessibleRecord, RecordActor } from '../domain/RecordActor';

export type RecordListScope = 'all' | 'mine' | 'shared';

/**
 * C-10 + REQ 12 + E-05 + E-08 (SOLID — S e D):
 * Lista os registros acessíveis na organização ativa com filtro opcional (`all`, `mine`, `shared`),
 * removendo o acesso direto do controller ao repositório.
 */
export class ListRecordsUseCase {
  constructor(private readonly recordRepository: IRecordRepository) {}

  public async execute(actor: RecordActor, scope: RecordListScope = 'all'): Promise<AccessibleRecord[]> {
    const accessible = await this.recordRepository.listAccessible(actor);
    if (scope === 'mine') return accessible.filter(({ access }) => access === 'OWNER');
    if (scope === 'shared') return accessible.filter(({ access }) => access === 'SHARED');
    return accessible;
  }
}
