import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { RecordActor } from '../domain/RecordActor';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';

export interface EvidenceFileResult {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

/**
 * C-10 + REQ 13 + E-05 (SOLID — S e D):
 * Recupera o arquivo de evidência (PNG) garantindo a regra de acesso na organização ativa,
 * sem expor repositório nem storage provider ao controller.
 */
export class GetEvidenceFileUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider
  ) {}

  public async execute(recordId: string, actor: RecordActor): Promise<EvidenceFileResult> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    const record = accessible?.record;
    if (!record || !record.filePath) {
      throw new RecordNotFoundError('Arquivo de evidência não encontrado.');
    }

    const buffer = await this.storageProvider.read(record.filePath);
    return {
      buffer,
      fileName: `evidence_${record.id}.png`,
      mimeType: 'image/png',
    };
  }
}
