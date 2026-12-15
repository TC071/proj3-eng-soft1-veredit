import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { effectiveStatus } from '../domain/Purchase';
import { PurchaseExpiredError, PurchaseNotFoundError, PurchaseNotPendingError } from '../domain/PurchaseErrors';
import { assertCanHandle, PurchaseActor, PurchaseView, toPurchaseView } from './purchaseView';

/**
 * REQ 05 (P4, SOLID — S): "Cancelar". PENDING -> CANCELLED, sem crédito. Já resolvida: 409.
 * Vencida: 409 (ela expira sozinha). A transição é condicional: se outro pedido resolveu a compra
 * no meio-tempo (um "Já paguei"), este recebe 409 e nada muda.
 */
export class CancelPurchaseUseCase {
  constructor(
    private readonly purchases: IPurchaseRepository,
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(actor: PurchaseActor, purchaseId: string): Promise<PurchaseView> {
    const current = await this.purchases.findById(actor.organizationId, purchaseId);
    if (!current) throw new PurchaseNotFoundError();
    assertCanHandle(current, actor);

    const now = this.clock();
    const status = effectiveStatus(current, now);
    if (status === 'EXPIRED') throw new PurchaseExpiredError();
    if (status !== 'PENDING') throw new PurchaseNotPendingError(status);

    const cancelled = await this.purchases.cancelIfPending(actor.organizationId, purchaseId, actor.userId, now);
    if (cancelled) return toPurchaseView(cancelled, now);

    // Perdeu a corrida: diz o que aconteceu com a compra
    const after = await this.purchases.findById(actor.organizationId, purchaseId);
    if (!after) throw new PurchaseNotFoundError();
    const afterStatus = effectiveStatus(after, now);
    if (afterStatus === 'EXPIRED') throw new PurchaseExpiredError();
    throw new PurchaseNotPendingError(afterStatus);
  }
}
