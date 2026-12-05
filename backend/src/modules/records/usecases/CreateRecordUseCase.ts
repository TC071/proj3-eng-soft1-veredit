import { v4 as uuidv4 } from 'uuid';
import { EvidenceRecord, CaptureType } from '../domain/EvidenceRecord';
import { IRecordRepository } from '../domain/IRecordRepository';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { IUserDirectory } from '../domain/IUserDirectory';
import { normalizeInternalReference, normalizeTitle } from '../domain/RecordAnnotations';

export interface CreateRecordDTO {
  userId: string;
  targetUrl: string;
  /** Título do registro (Apêndice A, REQ 08): obrigatório. */
  title: string;
  captureType?: CaptureType;
  internalReference?: string;
}

/**
 * REQ 08: Iniciar registro de conteúdo
 * Princípios SOLID:
 * - S (Single Responsibility): Responsável por iniciar e persistir o registro em estado PENDING.
 * - D (Dependency Inversion): Depende das interfaces IRecordRepository e ITargetUrlPolicy.
 */
export class CreateRecordUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly targetUrlPolicy: ITargetUrlPolicy,
    private readonly userDirectory: IUserDirectory
  ) {}

  public async execute(dto: CreateRecordDTO): Promise<EvidenceRecord> {
    if (!dto.targetUrl || !dto.targetUrl.startsWith('http')) {
      throw new Error('URL inválida. A URL deve iniciar com http:// ou https://');
    }

    // Título obrigatório (Apêndice A) e referência opcional (D09): anotações fora do hash
    const title = normalizeTitle(dto.title);
    const internalReference = normalizeInternalReference(dto.internalReference);

    // C11 (ADR 3): recusa esquemas diferentes de http/https e endereços internos (SSRF)
    await this.targetUrlPolicy.assertAllowed(dto.targetUrl);

    // D65: o registro pertence à organização. Por enquanto, a organização pessoal de quem cria;
    // a escolha da organização ativa vem com o E-03.
    const organizationId = await this.userDirectory.findPersonalOrganizationId(dto.userId);
    if (!organizationId) {
      throw new Error('Usuário sem organização: não é possível criar o registro.');
    }

    const record = new EvidenceRecord({
      id: uuidv4(),
      userId: dto.userId,
      organizationId,
      targetUrl: dto.targetUrl,
      status: 'PENDING',
      captureType: dto.captureType || 'SCREENSHOT',
      title,
      internalReference,
    });

    await this.recordRepository.save(record);
    return record;
  }
}

