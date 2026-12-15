import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { PurchaseView, toPurchaseView } from './purchaseView';

export const PURCHASE_LIST_LIMIT = 50;

/** REQ 05 (SOLID — S): compras da organização ativa, das mais novas para as mais antigas. Só o ADMIN. */
export class ListPurchasesUseCase {
  constructor(
    private readonly purchases: IPurchaseRepository,
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(organizationId: string): Promise<PurchaseView[]> {
    const now = this.clock();
    const list = await this.purchases.listByOrganization(organizationId, PURCHASE_LIST_LIMIT);
    return list.map((p) => toPurchaseView(p, now));
  }
}
