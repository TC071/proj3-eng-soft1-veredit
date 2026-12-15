import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { IIntegrityHasher } from '../domain/IIntegrityHasher';
import { IUserDirectory } from '../domain/IUserDirectory';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { RecordAccess, RecordActor } from '../domain/RecordActor';
import { isSuccessfulHttpStatus, readCaptureInfo } from '../domain/CaptureInfo';
import { readManifestInfo } from '../domain/EvidenceManifest';

export interface RecordDetailsResult {
  record: EvidenceRecord;
  /** E-05 (D80): OWNER se o usuário capturou; SHARED se foi compartilhado com ele (só lê e baixa). */
  access: RecordAccess;
  isIntegrityValid: boolean;
  /** C-09: o manifesto existe e confere com o hash registrado (undefined: registro sem manifesto). */
  isManifestIntegrityValid?: boolean;
  /** D10: só é prova garantida se concluiu, a página respondeu 2xx e o arquivo confere com o hash. */
  isEvidenceGuaranteed: boolean;
  /** Motivo para mostrar quando a prova não é garantida. */
  evidenceWarning?: string;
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

  public async execute(recordId: string, actor: RecordActor): Promise<RecordDetailsResult> {
    // ADR 3 (Segurança) + ADR 5 + E-05 (D80): só um registro que o usuário vê na organização ativa
    const accessible = await this.recordRepository.findAccessible(recordId, actor);
    if (!accessible) throw new RecordNotFoundError();
    const { record, access } = accessible;

    let isIntegrityValid = false;
    if (record.filePath && record.sha256Hash) {
      const fileExists = await this.storageProvider.exists(record.filePath);
      if (fileExists) {
        const fileBuffer = await this.storageProvider.read(record.filePath);
        isIntegrityValid = this.integrityHasher.verifyHash(fileBuffer, record.sha256Hash);
      }
    }

    const isManifestIntegrityValid = await this.verifyManifest(record);
    let { isEvidenceGuaranteed, evidenceWarning } = this.assessEvidence(record, isIntegrityValid);
    if (isEvidenceGuaranteed && isManifestIntegrityValid === false) {
      isEvidenceGuaranteed = false;
      evidenceWarning = 'O manifesto da coleta não foi encontrado ou não confere com o hash SHA-256 registrado.';
    }
    const responsibleName = await this.userDirectory.findUserName(record.userId);

    return {
      record,
      access,
      isIntegrityValid,
      isManifestIntegrityValid,
      isEvidenceGuaranteed,
      evidenceWarning,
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

  private async verifyManifest(record: EvidenceRecord): Promise<boolean | undefined> {
    const manifest = readManifestInfo(record);
    if (!manifest) return undefined;
    if (!(await this.storageProvider.exists(manifest.filePath))) return false;
    const manifestBytes = await this.storageProvider.read(manifest.filePath);
    return this.integrityHasher.verifyHash(manifestBytes, manifest.sha256);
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
    // D98: upload do cliente não tem resposta HTTP; a garantia é só a integridade (SHA-256, ADR 7).
    // D117: a gravação remota documenta uma navegação livre do usuário; o código HTTP da primeira
    // página vai no manifesto e nos detalhes, mas não decide a garantia
    if (capture?.source === 'CLIENT_UPLOAD' || capture?.source === 'REMOTE_BROWSER') return { isEvidenceGuaranteed: true };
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

