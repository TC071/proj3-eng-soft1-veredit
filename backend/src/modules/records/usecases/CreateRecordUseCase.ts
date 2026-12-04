import { v4 as uuidv4 } from 'uuid';
import { EvidenceRecord, CaptureType } from '../domain/EvidenceRecord';
import { IRecordRepository } from '../domain/IRecordRepository';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';

export interface CreateRecordDTO {
  userId: string;
  targetUrl: string;
  captureType?: CaptureType;
  internalReference?: string;
}

export const INTERNAL_REFERENCE_MAX_LENGTH = 120;

/**
 * REQ 08: Iniciar registro de conteúdo
 * Princípios SOLID:
 * - S (Single Responsibility): Responsável por iniciar e persistir o registro em estado PENDING.
 * - D (Dependency Inversion): Depende das interfaces IRecordRepository e ITargetUrlPolicy.
 */
export class CreateRecordUseCase {
  constructor(
    private readonly recordRepository: IRecordRepository,
    private readonly targetUrlPolicy: ITargetUrlPolicy
  ) {}

  public async execute(dto: CreateRecordDTO): Promise<EvidenceRecord> {
    if (!dto.targetUrl || !dto.targetUrl.startsWith('http')) {
      throw new Error('URL inválida. A URL deve iniciar com http:// ou https://');
    }

    // Referência interna é opcional: texto vazio vira "sem referência"
    const internalReference =
      typeof dto.internalReference === 'string' && dto.internalReference.trim()
        ? dto.internalReference.trim()
        : undefined;

    if (internalReference && internalReference.length > INTERNAL_REFERENCE_MAX_LENGTH) {
      throw new Error(`A referência interna deve ter no máximo ${INTERNAL_REFERENCE_MAX_LENGTH} caracteres.`);
    }

    // C11 (ADR 3): recusa esquemas diferentes de http/https e endereços internos (SSRF)
    await this.targetUrlPolicy.assertAllowed(dto.targetUrl);

    const record = new EvidenceRecord({
      id: uuidv4(),
      userId: dto.userId,
      targetUrl: dto.targetUrl,
      status: 'PENDING',
      captureType: dto.captureType || 'SCREENSHOT',
      internalReference,
    });

    await this.recordRepository.save(record);
    return record;
  }
}

