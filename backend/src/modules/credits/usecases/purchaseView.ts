import { PaymentInstructions } from '../domain/IPaymentMethodGateway';
import {
  ConfirmationMethod,
  effectiveStatus,
  PaymentMethod,
  Purchase,
  PurchaseStatus,
  shortPurchaseNumber,
} from '../domain/Purchase';
import { PurchaseNotFoundError } from '../domain/PurchaseErrors';

/** Quem pede uma operação sobre uma compra (organização ativa e papel conferidos na rota). */
export interface PurchaseActor {
  userId: string;
  organizationId: string;
  /** Pode comprar e resolver compras de qualquer membro (credits:purchase, P2). */
  isOrganizationAdmin: boolean;
}

/**
 * A compra como a API devolve. Sem CPF, telefone nem endereço (LGPD, P5): quem digitou já os tem,
 * e o comprovante fica guardado no banco.
 */
export interface PurchaseView {
  id: string;
  number: string;
  status: PurchaseStatus;
  packageId: string;
  packageName: string;
  credits: number;
  pricePerCreditCents: number;
  totalCents: number;
  paymentMethod: PaymentMethod;
  confirmationMethod: ConfirmationMethod | null;
  buyerId: string;
  expiresAt: string;
  createdAt: string;
  resolvedAt: string | null;
  /** Só enquanto a compra aguarda pagamento. */
  payment: PaymentInstructions | null;
}

export function toPurchaseView(purchase: Purchase, now: Date, payment: PaymentInstructions | null = null): PurchaseView {
  const status = effectiveStatus(purchase, now);
  return {
    id: purchase.id,
    number: shortPurchaseNumber(purchase.id),
    status,
    packageId: purchase.packageId,
    packageName: purchase.packageName,
    credits: purchase.credits,
    pricePerCreditCents: purchase.pricePerCreditCents,
    totalCents: purchase.totalCents,
    paymentMethod: purchase.paymentMethod,
    confirmationMethod: purchase.confirmationMethod,
    buyerId: purchase.buyerId,
    expiresAt: purchase.expiresAt.toISOString(),
    createdAt: purchase.createdAt.toISOString(),
    resolvedAt: purchase.resolvedAt ? purchase.resolvedAt.toISOString() : null,
    payment: status === 'PENDING' ? payment : null,
  };
}

/**
 * O comprador ou um administrador da organização ativa (P2). Os outros membros recebem 404,
 * como se a compra não existisse (D02). A compra já vem filtrada pela organização ativa.
 */
export function assertCanHandle(purchase: Purchase, actor: PurchaseActor): void {
  if (purchase.buyerId !== actor.userId && !actor.isOrganizationAdmin) throw new PurchaseNotFoundError();
}
