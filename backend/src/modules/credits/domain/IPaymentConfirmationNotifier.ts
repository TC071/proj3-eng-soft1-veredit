export interface PaymentConfirmationNotification {
  userId: string;
  amountCredits: number;
  newBalance: number;
  paymentReference: string;
  confirmedAt: Date;
}

/**
 * REQ 07 (C05, ADR 8, SOLID — D e I):
 * Porta de notificação de pagamento/crédito confirmado no módulo de créditos.
 * Isola o módulo `credits` da fila de e-mails do módulo `identity`.
 */
export interface IPaymentConfirmationNotifier {
  notifyPaymentConfirmed(data: PaymentConfirmationNotification): Promise<void>;
}
