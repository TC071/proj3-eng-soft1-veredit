import { IRecordRepository } from '../domain/IRecordRepository';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { RecordActor } from '../domain/RecordActor';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { RecordBusyError } from '../domain/RecordBusyError';
import { RecordValidationError } from '../domain/RecordValidationError';
import { normalizeInternalReference, normalizeTitle } from '../domain/RecordAnnotations';

export interface UpdateRecordAnnotationsDTO extends RecordActor {
  recordId: string;
  /** Ausente = manter o atual. Se enviado, não pode ser vazio (o título é obrigatório). */
  title?: unknown;
  /** Ausente = manter a atual. Texto vazio ou null = remover a referência. */
  internalReference?: unknown;
}

/**
 * C-13: editar o título e a referência interna depois da captura.
 * Princípios SOLID:
 * - S (Single Responsibility): altera só as anotações do usuário; a prova (arquivo, hash,
 *   metadados da captura) não muda, porque nenhum dos dois campos entra no hash (ADR 7).
 * - D (Dependency Inversion): depende apenas de IRecordRepository.
 */
export class UpdateRecordAnnotationsUseCase {
  constructor(private readonly recordRepository: IRecordRepository) {}

  public async execute(dto: UpdateRecordAnnotationsDTO): Promise<EvidenceRecord> {
    // E-05 (D80): registro que o usuário não vê (de outra organização, ou de outro membro e não
    // compartilhado) responde igual a inexistente
    const accessible = await this.recordRepository.findAccessible(dto.recordId, dto);
    if (!accessible) throw new RecordNotFoundError();
    // D82: quem recebeu o registro compartilhado não edita
    if (accessible.access !== 'OWNER') throw new NotRecordOwnerError('editar');
    const record = accessible.record;

    const changesTitle = dto.title !== undefined;
    const changesReference = dto.internalReference !== undefined;
    if (!changesTitle && !changesReference) {
      throw new RecordValidationError('Informe o título ou a referência interna a alterar.');
    }

    // Durante a captura, o fim dela regravaria o registro inteiro e desfaria a edição
    if (record.status === 'CAPTURING') {
      throw new RecordBusyError();
    }

    const title = changesTitle ? normalizeTitle(dto.title) : record.title;
    const internalReference = changesReference
      ? normalizeInternalReference(dto.internalReference)
      : record.internalReference;

    // A conferência acima responde rápido; esta, no próprio UPDATE, vale se a captura começou agora
    if (!(await this.recordRepository.updateAnnotations(record.id, { title, internalReference }))) {
      throw new RecordBusyError();
    }

    const updated = await this.recordRepository.findById(record.id);
    if (!updated) {
      throw new RecordNotFoundError();
    }
    return updated;
  }
}
