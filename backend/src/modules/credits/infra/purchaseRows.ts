import { Purchase } from '../domain/Purchase';

/**
 * Colunas e conversão de uma linha de creditos.purchases, usadas pelo PostgresPurchaseRepository
 * e pela aprovação no PostgresWalletRepository (a mesma tabela, um formato só).
 */
export const PURCHASE_COLUMNS = `id, organization_id, buyer_id, package_id, package_name, credits, price_per_credit_cents,
  total_cents, billing_full_name, billing_email, billing_cpf, billing_phone, billing_cep, billing_street,
  billing_number, billing_complement, billing_district, billing_city, billing_state, payment_method, pix_txid,
  pix_copy_paste, status, confirmation_method, expires_at, created_at, resolved_at, resolved_by`;

export function toPurchase(row: any): Purchase {
  return {
    id: row.id,
    organizationId: row.organization_id,
    buyerId: row.buyer_id,
    packageId: row.package_id,
    packageName: row.package_name,
    credits: Number(row.credits),
    pricePerCreditCents: Number(row.price_per_credit_cents),
    totalCents: Number(row.total_cents),
    billing: {
      fullName: row.billing_full_name,
      email: row.billing_email,
      cpf: row.billing_cpf,
      phone: row.billing_phone,
      cep: row.billing_cep,
      street: row.billing_street,
      number: row.billing_number,
      complement: row.billing_complement,
      district: row.billing_district,
      city: row.billing_city,
      state: row.billing_state,
    },
    paymentMethod: row.payment_method,
    status: row.status,
    confirmationMethod: row.confirmation_method,
    payment: { transactionId: row.pix_txid, pixCopyPaste: row.pix_copy_paste },
    expiresAt: new Date(row.expires_at),
    createdAt: new Date(row.created_at),
    resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    resolvedBy: row.resolved_by,
  };
}
