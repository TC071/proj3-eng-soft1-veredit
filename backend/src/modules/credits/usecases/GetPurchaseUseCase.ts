import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { IPaymentMethodGateway } from '../domain/IPaymentMethodGateway';
import { effectiveStatus } from '../domain/Purchase';
import { PurchaseNotFoundError } from '../domain/PurchaseErrors';
import { assertCanHandle, PurchaseActor, PurchaseView, toPurchaseView } from './purchaseView';

/**
 * REQ 06 (Tela 10, SOLID — S): o comprador ou um administrador consulta a compra da organização
 * ativa. De outra organização, ou de outro membro sem ser administrador: 404 (D02). Pendente
 * vencida aparece como EXPIRED, sem as instruções de pagamento.
 */
export class GetPurchaseUseCase {
  constructor(
    private readonly purchases: IPurchaseRepository,
    private readonly gateway: IPaymentMethodGateway,
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(actor: PurchaseActor, purchaseId: string): Promise<PurchaseView> {
    const purchase = await this.purchases.findById(actor.organizationId, purchaseId);
    if (!purchase) throw new PurchaseNotFoundError();
    assertCanHandle(purchase, actor);
    const now = this.clock();
    const instructions = effectiveStatus(purchase, now) === 'PENDING' ? await this.gateway.instructions(purchase) : null;
    return toPurchaseView(purchase, now, instructions);
  }
}
