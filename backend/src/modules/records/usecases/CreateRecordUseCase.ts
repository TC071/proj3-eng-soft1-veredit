import { v4 as uuidv4 } from 'uuid';
import { EvidenceRecord, CaptureType } from '../domain/EvidenceRecord';
import { IRecordRepository } from '../domain/IRecordRepository';

export interface CreateRecordDTO {
  userId: string;
  targetUrl: string;
  /** Título do registro (Apêndice A, REQ 08): obrigatório. */
  title: string;
  captureType?: CaptureType;
  internalReference?: string;
}

export const INTERNAL_REFERENCE_MAX_LENGTH = 120;
export const TITLE_MAX_LENGTH = 200;

/**
 * REQ 08: Iniciar registro de conteúdo
 * Princípios SOLID:
 * - S (Single Responsibility): Responsável por iniciar e persistir o registro em estado PENDING.
 * - D (Dependency Inversion): Depende da interface IRecordRepository.
 */
export class CreateRecordUseCase {
  constructor(private readonly recordRepository: IRecordRepository) {}

  public async execute(dto: CreateRecordDTO): Promise<EvidenceRecord> {
    if (!dto.targetUrl || !dto.targetUrl.startsWith('http')) {
      throw new Error('URL inválida. A URL deve iniciar com http:// ou https://');
    }

    // Título é obrigatório (Apêndice A). Como a referência, é anotação do usuário e não entra no hash.
    const title = typeof dto.title === 'string' ? dto.title.trim() : '';
    if (!title) {
      throw new Error('Informe o título do registro.');
    }
    if (title.length > TITLE_MAX_LENGTH) {
      throw new Error(`O título deve ter no máximo ${TITLE_MAX_LENGTH} caracteres.`);
    }

    // Referência interna é opcional: texto vazio vira "sem referência"
    const internalReference =
      typeof dto.internalReference === 'string' && dto.internalReference.trim()
        ? dto.internalReference.trim()
        : undefined;

    if (internalReference && internalReference.length > INTERNAL_REFERENCE_MAX_LENGTH) {
      throw new Error(`A referência interna deve ter no máximo ${INTERNAL_REFERENCE_MAX_LENGTH} caracteres.`);
    }

    const record = new EvidenceRecord({
      id: uuidv4(),
      userId: dto.userId,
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

