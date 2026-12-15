import { LedgerEntry } from './LedgerEntry';
import { Purchase } from './Purchase';

export interface CreditPurchaseInput {
  organizationId: string;
  purchaseId: string;
  /** Quem clicou em "Já paguei" (o comprador ou um administrador) */
  confirmedBy: string;
  now: Date;
}

/**
 * REQ 05 (P4, D64, D88, SOLID — I): aprova a compra e credita a carteira EXATAMENTE UMA VEZ.
 * Numa única transação: bloqueia a carteira (FOR UPDATE, criando-a se preciso, D87), faz a
 * transição condicional PENDING -> APPROVED (só dentro da validade) e grava o lançamento PURCHASE
 * com a quantidade de créditos guardada na compra. O índice único por compra no extrato é a
 * barreira final contra crédito em dobro.
 *
 * Erros: PurchaseNotFoundError, PurchaseNotPendingError (já aprovada/cancelada/expirada, inclusive
 * por um pedido simultâneo), PurchaseExpiredError, BalanceCeilingError (D89). Em qualquer erro,
 * nada muda.
 *
 * Porta separada do IWalletRepository (princípio I): quem só concede ou reserva não a vê.
 */
export interface ICreditPurchaseLedger {
  creditPurchase(input: CreditPurchaseInput): Promise<{ entry: LedgerEntry; balance: number; purchase: Purchase }>;
}
