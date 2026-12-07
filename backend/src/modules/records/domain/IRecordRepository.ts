import { EvidenceRecord } from './EvidenceRecord';

/**
 * Interface para persistência de registros probatórios (Schema: registros).
 * - D (Dependency Inversion): O domínio depende desta abstração.
 */
export interface IRecordRepository {
  save(record: EvidenceRecord): Promise<void>;
  update(record: EvidenceRecord): Promise<void>;
  /**
   * Passa o registro para CAPTURING de forma atômica (D65), com started_at = startedAt, e devolve
   * o registro atualizado. Só pega um registro PENDING ou FAILED, ou um CAPTURING cuja captura
   * começou antes de abandonedBefore (o processo caiu no meio dela). Devolve null se outro pedido
   * está capturando ou se a prova já foi concluída: duas capturas não rodam juntas no mesmo
   * registro, e uma prova concluída não é refeita.
   */
  claimForCapture(id: string, startedAt: Date, abandonedBefore: Date): Promise<EvidenceRecord | null>;
  findById(id: string): Promise<EvidenceRecord | null>;
  /** Registros do usuário na organização (D79), do mais novo para o mais antigo. */
  findByUserAndOrganization(userId: string, organizationId: string): Promise<EvidenceRecord[]>;
  /**
   * Altera só as anotações do usuário (título e referência interna, C-13).
   * Não toca em status, arquivo, hash nem metadados de captura. referência undefined = remover.
   * Devolve false, sem alterar nada, se o registro estiver em captura: a captura regravaria
   * as anotações com a cópia que leu ao começar.
   */
  updateAnnotations(recordId: string, annotations: { title?: string; internalReference?: string }): Promise<boolean>;
}

