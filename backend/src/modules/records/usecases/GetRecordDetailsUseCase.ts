import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IUserDirectory } from '../domain/IUserDirectory';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';

export interface RecordDetailsResult {
  record: EvidenceRecord;
  isIntegrityValid: boolean;
  /** Usuário responsável pelo registro (Apêndice A, REQ 13). name é null se o usuário não existir mais. */
  responsibleUser: { id: string; name: string | null };
  /** Informações dos dados registrados (Apêndice A, REQ 13): arquivos de evidência guardados. */
  evidenceSummary: { imageCount: number; videoCount: number };
}

/**
 * REQ 13: Visualizar detalhes do registro com verificação de integridade
 * Princípios SOLID:
 * - S (Single Responsibility): Consulta de evidência probatória e validação de autenticidade.
 * - D (Dependency Inversion): Depende de abstrações de repositório, armazenamento e hasher.
 */
export class GetRecordDetailsUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider,
    private readonly integrityHasher: IIntegrityHasher,
    private readonly userDirectory: IUserDirectory
  ) {}

  public async execute(recordId: string, userId: string): Promise<RecordDetailsResult> {
    const record = await this.recordRepository.findById(recordId);
    // ADR 3 (Segurança) + ADR 5: só o dono do registro (userId vindo do JWT) pode visualizá-lo
    if (!record || record.userId !== userId) {
      throw new RecordNotFoundError();
    }

    let isIntegrityValid = false;
    if (record.filePath && record.sha256Hash) {
      const fileExists = await this.storageProvider.exists(record.filePath);
      if (fileExists) {
        const fileBuffer = await this.storageProvider.read(record.filePath);
        isIntegrityValid = this.integrityHasher.verifyHash(fileBuffer, record.sha256Hash);
      }
    }

    const responsibleName = await this.userDirectory.findUserName(record.userId);

    return {
      record,
      isIntegrityValid,
      responsibleUser: { id: record.userId, name: responsibleName },
      evidenceSummary: this.summarizeEvidence(record),
    };
  }

  /** Hoje cada captura gera no máximo um arquivo: um PNG (SCREENSHOT) ou, no futuro, um vídeo (VIDEO). */
  private summarizeEvidence(record: EvidenceRecord): { imageCount: number; videoCount: number } {
    const hasFile = record.status === 'COMPLETED' && Boolean(record.filePath);
    return {
      imageCount: hasFile && record.captureType === 'SCREENSHOT' ? 1 : 0,
      videoCount: hasFile && record.captureType === 'VIDEO' ? 1 : 0,
    };
  }
}

