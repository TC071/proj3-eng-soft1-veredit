import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { ICreditPurchaseLedger } from '../domain/ICreditPurchaseLedger';
import { IPaymentConfirmationNotifier } from '../domain/IPaymentConfirmationNotifier';
import { LedgerEntry } from '../domain/LedgerEntry';
import { effectiveStatus } from '../domain/Purchase';
import { PurchaseExpiredError, PurchaseNotFoundError, PurchaseNotPendingError } from '../domain/PurchaseErrors';
import { assertCanHandle, PurchaseActor, PurchaseView, toPurchaseView } from './purchaseView';

/**
 * REQ 05 e 07 (P4, P6, SOLID — S): "Já paguei". Numa única transação (ICreditPurchaseLedger),
 * a compra vai de PENDING para APPROVED e a carteira recebe o lançamento PURCHASE. Depois do commit,
 * o e-mail de compra confirmada é enfileirado para o comprador; falha no e-mail não desfaz nada.
 *
 * Duplo clique ou dois pedidos ao mesmo tempo: o segundo recebe PurchaseNotPendingError (409) e
 * nada é creditado de novo. Compra vencida: PurchaseExpiredError (409).
 * Ninguém confere o PIX (simulação): a confirmação fica marcada como declarada pelo comprador.
 */
export class ConfirmPurchaseUseCase {
  constructor(
    private readonly purchases: IPurchaseRepository,
    private readonly ledger: ICreditPurchaseLedger,
    private readonly notifier?: IPaymentConfirmationNotifier,
    private readonly clock: () => Date = () => new Date()
  ) {}

  public async execute(
    actor: PurchaseActor,
    purchaseId: string
  ): Promise<{ purchase: PurchaseView; balance: number; entry: LedgerEntry }> {
    const current = await this.purchases.findById(actor.organizationId, purchaseId);
    if (!current) throw new PurchaseNotFoundError();
    assertCanHandle(current, actor);

    const now = this.clock();
    // Respostas claras antes da transação; a transição condicional no banco decide as corridas
    const status = effectiveStatus(current, now);
    if (status === 'EXPIRED') throw new PurchaseExpiredError();
    if (status !== 'PENDING') throw new PurchaseNotPendingError(status);

    const { entry, balance, purchase } = await this.ledger.creditPurchase({
      organizationId: actor.organizationId,
      purchaseId,
      confirmedBy: actor.userId,
      now,
    });

    if (this.notifier) {
      try {
        await this.notifier.notifyPaymentConfirmed({
          userId: purchase.buyerId,
          purchaseId: purchase.id,
          packageName: purchase.packageName,
          amountCredits: purchase.credits,
          totalCents: purchase.totalCents,
          newBalance: balance,
          confirmationMethod: purchase.confirmationMethod ?? 'SELF_DECLARED',
          confirmedAt: purchase.resolvedAt ?? entry.createdAt,
        });
      } catch (err: any) {
        // Sem dados pessoais no log: só o número da compra
        console.error(`Erro ao enfileirar o e-mail da compra ${purchase.id}:`, err?.message ?? err);
      }
    }

    return { purchase: toPurchaseView(purchase, now), balance, entry };
  }
}
