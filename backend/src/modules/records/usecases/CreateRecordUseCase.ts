import { v4 as uuidv4 } from 'uuid';
import { EvidenceRecord, CaptureType } from '../domain/EvidenceRecord';
import { IRecordRepository } from '../domain/IRecordRepository';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { normalizeInternalReference, normalizeTitle } from '../domain/RecordAnnotations';
import { IntegrityLevel, defaultIntegrityLevel } from '../domain/IntegrityLevel';
import { ICaptureModeCatalog } from '../domain/CaptureModeCatalog';

export interface CreateRecordDTO {
  userId: string;
  /** Organização ativa da sessão (E-03): a dona do registro (D79). O papel já foi conferido na rota. */
  organizationId: string;
  targetUrl: string;
  /** Título do registro (Apêndice A, REQ 08): obrigatório. */
  title: string;
  captureType?: CaptureType;
  /** D116: alta ou baixa integridade. Sem valor, o padrão do tipo (modo anterior à D116). */
  integrityLevel?: IntegrityLevel;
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
    /** D116: combinações oferecidas por este servidor; sem catálogo, todas. */
    private readonly captureModes?: ICaptureModeCatalog
  ) {}

  public async execute(dto: CreateRecordDTO): Promise<EvidenceRecord> {
    if (!dto.targetUrl || !dto.targetUrl.startsWith('http')) {
      throw new Error('URL inválida. A URL deve iniciar com http:// ou https://');
    }

    // Título obrigatório (Apêndice A) e referência opcional (D09): anotações fora do hash
    const title = normalizeTitle(dto.title);
    const internalReference = normalizeInternalReference(dto.internalReference);

    // D116: a combinação de tipo e nível precisa estar no ar (ex.: navegador remoto ligado)
    const captureType = dto.captureType || 'SCREENSHOT';
    const integrityLevel = dto.integrityLevel ?? defaultIntegrityLevel(captureType);
    this.captureModes?.assertAvailable(captureType, integrityLevel);

    // C11 (ADR 3): recusa esquemas diferentes de http/https e endereços internos (SSRF)
    await this.targetUrlPolicy.assertAllowed(dto.targetUrl);

    const record = new EvidenceRecord({
      id: uuidv4(),
      userId: dto.userId,
      // D65 e D79: o registro pertence à organização ativa de quem cria
      organizationId: dto.organizationId,
      targetUrl: dto.targetUrl,
      status: 'PENDING',
      captureType,
      integrityLevel,
      title,
      internalReference,
    });

    await this.recordRepository.save(record);
    return record;
  }
}

