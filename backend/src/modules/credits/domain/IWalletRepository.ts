import { LedgerEntry } from './LedgerEntry';

export interface StatementPage {
  /** Do mais novo para o mais antigo. */
  entries: LedgerEntry[];
}

/**
 * E-06 (C09, D64, D86 a D88): carteira de créditos de uma organização. Só o esquema `creditos` (ADR 4).
 * A carteira é criada no primeiro lançamento; sem carteira, o saldo é 0 e o extrato é vazio.
 * O saldo é mantido pelo banco (soma dos lançamentos) e nunca fica negativo.
 */
export interface IWalletRepository {
  getBalance(organizationId: string): Promise<number>;
  /** before: id do último lançamento já visto (cursor). Um id de outra carteira não devolve nada. */
  listEntries(organizationId: string, options: { limit: number; before?: string }): Promise<StatementPage>;
  /** Concessão: cria a carteira se preciso, bloqueia e grava. Devolve o lançamento e o saldo novo. */
  grant(organizationId: string, amount: number, authorId: string, note: string): Promise<{ entry: LedgerEntry; balance: number }>;
  /**
   * Reserva para a captura de um registro (E-07): bloqueia a carteira (FOR UPDATE), confere o saldo e grava.
   * Sem saldo: InsufficientCreditsError. Reserva aberta ou captura já cobrada: CaptureAlreadyReservedError.
   * amount precisa ser um inteiro positivo (senão, CreditValidationError).
   * ATENÇÃO (E-07): quem chama garante que o registro é da organização. A trava do banco por registro vale
   * para todas as carteiras: uma reserva de outra organização no mesmo registro bloquearia a captura dele.
   */
  reserve(organizationId: string, recordId: string, amount: number, authorId: string): Promise<LedgerEntry>;
  /** Busca uma reserva ainda aberta (sem CONFIRM nem REFUND) para o registro nesta carteira. */
  findOpenReservationId(organizationId: string, recordId: string): Promise<string | null>;
  /** Captura concluída: a reserva vira consumo. Reserva inexistente ou já concluída: ReservationNotOpenError. */
  confirm(organizationId: string, reservationId: string, authorId: string): Promise<LedgerEntry>;
  /** Captura falhou: devolve exatamente o reservado (ADR 3). Mesmos erros do confirm. */
  refund(organizationId: string, reservationId: string, authorId: string): Promise<LedgerEntry>;
}
