import { IEmailQueue } from '../../identity/domain/IEmailQueue';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import {
  IPaymentConfirmationNotifier,
  PaymentConfirmationNotification,
} from '../domain/IPaymentConfirmationNotifier';

/**
 * REQ 07 (C05, ADR 8, SOLID — D):
 * Adaptador que consulta o comprador no módulo de identidade e enfileira
 * o e-mail de compra confirmada na caixa de saída assíncrona (C05).
 * Comprador apagado: não enfileira e não falha.
 */
export class IdentityPaymentConfirmationNotifier implements IPaymentConfirmationNotifier {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly emailQueue: IEmailQueue,
    private readonly walletUrl: string
  ) {}

  public async notifyPaymentConfirmed(data: PaymentConfirmationNotification): Promise<void> {
    const user = await this.userRepository.findById(data.userId);
    if (!user) return;

    await this.emailQueue.enqueue({
      to: user.email,
      template: 'paymentConfirmed',
      data: {
        name: user.name,
        purchaseId: data.purchaseId,
        packageName: data.packageName,
        amountCredits: data.amountCredits,
        totalCents: data.totalCents,
        newBalance: data.newBalance,
        confirmationMethod: data.confirmationMethod,
        confirmedAt: data.confirmedAt.toISOString(),
        walletUrl: this.walletUrl,
      },
    });
  }
}
