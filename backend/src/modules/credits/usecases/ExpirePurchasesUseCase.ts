import { IPurchaseRepository } from '../domain/IPurchaseRepository';

/**
 * REQ 05 (P4, P5, SOLID — S): rotina periódica (no timer da retenção de dados, D56):
 * - marca como EXPIRED as compras pendentes cuja validade passou;
 * - apaga telefone e endereço das compras canceladas ou expiradas há mais de `retentionDays`
 *   (DATA_RETENTION_DAYS). As aprovadas guardam o faturamento (comprovante).
 */
export class ExpirePurchasesUseCase {
  constructor(
    private readonly purchases: IPurchaseRepository,
    private readonly options: { retentionDays: number },
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(): Promise<{ expired: number; billingPurged: number }> {
    const now = this.clock();
    const expired = await this.purchases.expireOverdue(now);
    const cutoff = new Date(now.getTime() - this.options.retentionDays * 24 * 60 * 60_000);
    const billingPurged = await this.purchases.purgeBillingOfUnpaid(cutoff);
    return { expired, billingPurged };
  }
}
