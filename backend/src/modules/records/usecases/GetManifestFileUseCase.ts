import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { RecordActor } from '../domain/RecordActor';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { manifestDownloadName, readManifestInfo } from '../domain/EvidenceManifest';

export interface ManifestFileResult {
  buffer: Buffer;
  fileName: string;
}

/**
 * C-10 + C-09 + E-05 (SOLID — S e D):
 * Recupera os bytes exatos do manifesto da coleta (JSON) respeitando o isolamento organizacional,
 * sem expor repositório nem storage provider ao controller.
 */
export class GetManifestFileUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider
  ) {}

  public async execute(recordId: string, actor: RecordActor): Promise<ManifestFileResult> {
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    const record = accessible?.record;
    const manifest = record ? readManifestInfo(record) : undefined;
    if (!record || !manifest) {
      throw new RecordNotFoundError('Manifesto da evidência não encontrado.');
    }

    const buffer = await this.storageProvider.read(manifest.filePath);
    return {
      buffer,
      fileName: manifestDownloadName(record.id),
    };
  }
}
