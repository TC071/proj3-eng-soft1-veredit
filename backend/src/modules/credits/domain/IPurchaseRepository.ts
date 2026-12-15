import { NewPurchase, Purchase } from './Purchase';

/**
 * REQ 05 (P4, P5): compras de créditos, no esquema `creditos` (ADR 4).
 * Toda busca é pela organização: uma compra de outra organização simplesmente não aparece (D02).
 * A aprovação não fica aqui: ela grava o crédito junto, na mesma transação (ICreditPurchaseLedger).
 */
export interface IPurchaseRepository {
  create(purchase: NewPurchase): Promise<Purchase>;
  findById(organizationId: string, purchaseId: string): Promise<Purchase | null>;
  /** Mais novas primeiro. */
  listByOrganization(organizationId: string, limit: number): Promise<Purchase[]>;
  /**
   * PENDING -> CANCELLED, só se ainda estiver pendente e dentro da validade
   * (`UPDATE ... WHERE status = 'PENDING'`). Devolve a compra cancelada, ou null se outro
   * pedido mudou o estado antes (quem chama relê para dizer o porquê).
   */
  cancelIfPending(organizationId: string, purchaseId: string, userId: string, now: Date): Promise<Purchase | null>;
  /** Marca como EXPIRED as pendentes vencidas. Devolve quantas. */
  expireOverdue(now: Date): Promise<number>;
  /**
   * P5 (LGPD, D56): apaga telefone e endereço das compras canceladas ou expiradas que saíram de
   * PENDING antes de `cutoff`. As aprovadas guardam o faturamento (comprovante). Devolve quantas.
   */
  purgeBillingOfUnpaid(cutoff: Date): Promise<number>;
}
