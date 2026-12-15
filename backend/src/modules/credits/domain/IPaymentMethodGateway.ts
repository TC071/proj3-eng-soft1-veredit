import { PaymentMethod, PaymentReference, Purchase } from './Purchase';

/** O que a tela mostra para pagar (REQ 06): para o PIX, o código copia e cola e o QR Code. */
export interface PaymentInstructions {
  method: PaymentMethod;
  pixCopyPaste: string;
  /** Imagem do QR Code em `data:image/png;base64,...` */
  qrCodeDataUrl: string;
  /** Nome do recebedor, como sai no aplicativo do banco */
  receiverName: string;
}

/**
 * REQ 06 (P4, SOLID — O e L): meio de pagamento. Hoje, o PIX estático gerado pelo próprio
 * backend (StaticPixGateway). Um gateway real (Mercado Pago, por exemplo) entra depois como
 * outra implementação, sem mudar os casos de uso.
 */
export interface IPaymentMethodGateway {
  readonly method: PaymentMethod;
  /** Prepara o pagamento de uma compra nova: devolve o que fica guardado nela. */
  start(input: { totalCents: number }): Promise<PaymentReference>;
  /** Instruções de pagamento a partir do que foi guardado (para mostrar de novo na tela). */
  instructions(purchase: Pick<Purchase, 'payment' | 'totalCents'>): Promise<PaymentInstructions>;
}
