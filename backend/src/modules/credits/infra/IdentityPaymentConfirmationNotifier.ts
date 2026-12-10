import { IEmailQueue } from '../../identity/domain/IEmailQueue';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import {
  IPaymentConfirmationNotifier,
  PaymentConfirmationNotification,
} from '../domain/IPaymentConfirmationNotifier';

/**
 * REQ 07 (C05, ADR 8, SOLID — D):
 * Adaptador que consulta o destinatário no módulo de identidade e enfileira
 * o e-mail de confirmação de pagamento na caixa de saída assíncrona (C05).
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
        amountCredits: data.amountCredits,
        newBalance: data.newBalance,
        paymentReference: data.paymentReference,
        confirmedAt: data.confirmedAt.toISOString(),
        walletUrl: this.walletUrl,
      },
    });
  }
}
