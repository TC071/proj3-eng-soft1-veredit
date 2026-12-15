import { ConfirmationMethod } from './Purchase';

export interface PaymentConfirmationNotification {
  /** Quem comprou (P6): recebe o e-mail mesmo que outro administrador tenha confirmado. */
  userId: string;
  purchaseId: string;
  packageName: string;
  amountCredits: number;
  totalCents: number;
  newBalance: number;
  confirmationMethod: ConfirmationMethod;
  confirmedAt: Date;
}

/**
 * REQ 07 (C05, ADR 8, P6, SOLID — D e I): aviso de compra de créditos confirmada.
 * Isola o módulo `credits` da fila de e-mails do módulo `identity`. Só a compra usa esta porta;
 * a concessão manual tem a sua (ICreditGrantNotifier, EM-02).
 */
export interface IPaymentConfirmationNotifier {
  notifyPaymentConfirmed(data: PaymentConfirmationNotification): Promise<void>;
}
