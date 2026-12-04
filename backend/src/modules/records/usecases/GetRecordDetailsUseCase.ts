import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { isSuccessfulHttpStatus, readCaptureInfo } from '../domain/CaptureInfo';

export interface RecordDetailsResult {
  record: EvidenceRecord;
  isIntegrityValid: boolean;
  /** D10: só é prova garantida se concluiu, a página respondeu 2xx e o arquivo confere com o hash. */
  isEvidenceGuaranteed: boolean;
  /** Motivo para mostrar quando a prova não é garantida. */
  evidenceWarning?: string;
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
    private readonly integrityHasher: IIntegrityHasher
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

    const { isEvidenceGuaranteed, evidenceWarning } = this.assessEvidence(record, isIntegrityValid);

    return {
      record,
      isIntegrityValid,
      isEvidenceGuaranteed,
      evidenceWarning,
    };
  }

  private assessEvidence(
    record: EvidenceRecord,
    isIntegrityValid: boolean
  ): { isEvidenceGuaranteed: boolean; evidenceWarning?: string } {
    const capture = readCaptureInfo(record);

    if (record.status === 'FAILED') {
      return { isEvidenceGuaranteed: false, evidenceWarning: capture?.failureReason || 'A captura falhou.' };
    }
    if (record.status !== 'COMPLETED') {
      return { isEvidenceGuaranteed: false, evidenceWarning: 'A captura ainda não foi concluída.' };
    }
    if (!isIntegrityValid) {
      return {
        isEvidenceGuaranteed: false,
        evidenceWarning: 'O arquivo da evidência não foi encontrado ou não confere com o hash SHA-256 registrado.',
      };
    }
    if (capture?.httpStatus === undefined) {
      return {
        isEvidenceGuaranteed: false,
        evidenceWarning:
          'Captura feita antes do registro do código HTTP: não é possível confirmar que a página respondeu sem erro.',
      };
    }
    if (!isSuccessfulHttpStatus(capture.httpStatus)) {
      return {
        isEvidenceGuaranteed: false,
        evidenceWarning: `A página respondeu com o código HTTP ${capture.httpStatus}, que não indica sucesso.`,
      };
    }
    return { isEvidenceGuaranteed: true };
  }
}

