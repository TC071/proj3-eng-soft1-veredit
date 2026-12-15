import { randomBytes } from 'crypto';
import QRCode from 'qrcode';
import { IPaymentMethodGateway, PaymentInstructions } from '../domain/IPaymentMethodGateway';
import { IPixPayloadBuilder } from '../domain/IPixPayloadBuilder';
import { PaymentReference, Purchase } from '../domain/Purchase';
import { PIX_LIMITS, sanitizePixText } from './BrCodePixPayloadBuilder';

export interface StaticPixConfig {
  key: string;
  receiverName: string;
  receiverCity: string;
}

const TXID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TXID_LENGTH = 25;

/** Identificador da transação: 25 letras e números aleatórios (o máximo do BR Code). */
function randomTransactionId(): string {
  const bytes = randomBytes(TXID_LENGTH);
  return Array.from(bytes, (b) => TXID_ALPHABET[b % TXID_ALPHABET.length]).join('');
}

/**
 * REQ 06 (P4, SOLID — L e D): PIX estático para a chave da plataforma, gerado no próprio backend,
 * sem API externa. O QR Code sai como imagem PNG em base64 (a tela só mostra a imagem).
 * Ninguém confere se o PIX foi pago: a confirmação é declarada pelo comprador (simulação).
 */
export class StaticPixGateway implements IPaymentMethodGateway {
  public readonly method = 'PIX' as const;

  constructor(
    private readonly builder: IPixPayloadBuilder,
    private readonly config: StaticPixConfig
  ) {}

  public async start(input: { totalCents: number }): Promise<PaymentReference> {
    const transactionId = randomTransactionId();
    const pixCopyPaste = this.builder.build({
      key: this.config.key,
      receiverName: this.config.receiverName,
      receiverCity: this.config.receiverCity,
      amountCents: input.totalCents,
      transactionId,
    });
    return { transactionId, pixCopyPaste };
  }

  public async instructions(purchase: Pick<Purchase, 'payment' | 'totalCents'>): Promise<PaymentInstructions> {
    const qrCodeDataUrl = await QRCode.toDataURL(purchase.payment.pixCopyPaste, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
    });
    return {
      method: 'PIX',
      pixCopyPaste: purchase.payment.pixCopyPaste,
      qrCodeDataUrl,
      receiverName: sanitizePixText(this.config.receiverName, PIX_LIMITS.receiverName),
    };
  }
}
