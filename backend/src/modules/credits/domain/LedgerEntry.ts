/**
 * E-06 (C09, D64): um lançamento do extrato da carteira. Imutável no banco.
 * - GRANT: concessão (amount > 0)
 * - RESERVE: reserva ao iniciar uma captura (amount < 0)
 * - CONFIRM: captura concluída; a reserva vira consumo (amount = 0)
 * - REFUND: captura falhou; devolve exatamente o reservado (amount > 0)
 * - PURCHASE: compra de créditos aprovada (amount > 0), uma por compra (REQ 05)
 */
export type LedgerEntryType = 'GRANT' | 'RESERVE' | 'CONFIRM' | 'REFUND' | 'PURCHASE';

export interface LedgerEntry {
  id: string;
  type: LedgerEntryType;
  amount: number;
  /** Registro da captura. Nulo em GRANT e PURCHASE. */
  recordId: string | null;
  /** Reserva que um CONFIRM ou REFUND conclui. Nulo nos outros. */
  reservationId: string | null;
  /** Compra que um PURCHASE credita. Nulo nos outros. */
  purchaseId: string | null;
  authorId: string;
  note: string | null;
  createdAt: Date;
}

/** Q1 da sprint: 1 crédito por captura de tela, até existirem os pacotes (R4). O E-07 usa. */
export const CAPTURE_COST = 1;

/** D89: teto de uma concessão, contra erro de digitação e abuso (qualquer usuário é ADMIN da pessoal). */
export const MAX_GRANT_AMOUNT = 10_000;
/** D89: teto do saldo de uma carteira (a coluna é INTEGER, até 2.147.483.647). */
export const MAX_BALANCE = 1_000_000_000;
export const NOTE_MIN_LENGTH = 3;
export const NOTE_MAX_LENGTH = 500;
