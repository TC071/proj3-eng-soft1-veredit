import { EvidenceRecord } from './EvidenceRecord';

/**
 * Interface para persistência de registros probatórios (Schema: registros).
 * - D (Dependency Inversion): O domínio depende desta abstração.
 */
export interface IRecordRepository {
  save(record: EvidenceRecord): Promise<void>;
  update(record: EvidenceRecord): Promise<void>;
  /**
   * Passa o registro para CAPTURING de forma atômica (D65), só se ele estiver PENDING ou FAILED,
   * e devolve o registro atualizado. Devolve null se outro pedido já o pegou ou se já foi concluído:
   * duas capturas simultâneas não podem rodar no mesmo registro, e uma prova concluída não é refeita.
   */
  claimForCapture(id: string): Promise<EvidenceRecord | null>;
  findById(id: string): Promise<EvidenceRecord | null>;
  findByUserId(userId: string): Promise<EvidenceRecord[]>;
  /**
   * Altera só as anotações do usuário (título e referência interna, C-13).
   * Não toca em status, arquivo, hash nem metadados de captura. referência undefined = remover.
   */
  updateAnnotations(recordId: string, annotations: { title?: string; internalReference?: string }): Promise<void>;
}

