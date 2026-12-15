/**
 * REQ 05 e 06 (P4): compra de créditos. Guarda uma CÓPIA do pacote no momento da compra
 * (nome, créditos, preço), para que mudar o catálogo depois não mude compras já feitas.
 *
 * Estados: PENDING -> APPROVED | CANCELLED | EXPIRED. Só sai de PENDING, uma vez (transição
 * condicional no banco). APPROVED grava, na mesma transação, o lançamento PURCHASE na carteira.
 */
export type PurchaseStatus = 'PENDING' | 'APPROVED' | 'CANCELLED' | 'EXPIRED';
export type PaymentMethod = 'PIX';
/**
 * Como o pagamento foi confirmado. SELF_DECLARED: o próprio comprador clicou em "Já paguei"
 * (simulação, P4: ninguém confere o PIX). Um gateway real acrescentaria, por exemplo, GATEWAY.
 */
export type ConfirmationMethod = 'SELF_DECLARED';

/** Faturamento guardado. Telefone e endereço viram null quando apagados (P5, compras não aprovadas). */
export interface PurchaseBilling {
  fullName: string;
  email: string;
  cpf: string;
  phone: string | null;
  cep: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
}

/** Dados do pagamento guardados na compra (para o PIX: identificador e código copia e cola). */
export interface PaymentReference {
  transactionId: string;
  pixCopyPaste: string;
}

export interface Purchase {
  id: string;
  organizationId: string;
  buyerId: string;
  packageId: string;
  packageName: string;
  credits: number;
  pricePerCreditCents: number;
  totalCents: number;
  billing: PurchaseBilling;
  paymentMethod: PaymentMethod;
  /** Como está gravado no banco. Para mostrar, use effectiveStatus (pendente vencida = EXPIRED). */
  status: PurchaseStatus;
  confirmationMethod: ConfirmationMethod | null;
  payment: PaymentReference;
  expiresAt: Date;
  createdAt: Date;
  /** Quando saiu de PENDING, e quem fez (null na expiração automática). */
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

/** Compra nova, antes de ir ao banco (o id e as datas de criação vêm do repositório). */
export type NewPurchase = Omit<Purchase, 'id' | 'status' | 'confirmationMethod' | 'createdAt' | 'resolvedAt' | 'resolvedBy'>;

/** A compra pendente cuja validade passou aparece como EXPIRED, mesmo antes da rotina marcá-la. */
export function effectiveStatus(purchase: Pick<Purchase, 'status' | 'expiresAt'>, now: Date): PurchaseStatus {
  return purchase.status === 'PENDING' && purchase.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : purchase.status;
}

/** Número curto da compra, para o extrato e as telas (os 8 primeiros caracteres do id). */
export function shortPurchaseNumber(purchaseId: string): string {
  return purchaseId.substring(0, 8);
}

/** Validade padrão do PIX (PURCHASE_EXPIRATION_MINUTES). */
export const DEFAULT_PURCHASE_EXPIRATION_MINUTES = 30;
