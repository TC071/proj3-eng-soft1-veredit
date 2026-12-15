import { v4 as uuidv4 } from 'uuid';
import { Pool } from 'pg';
import { IPurchaseRepository } from '../domain/IPurchaseRepository';
import { NewPurchase, Purchase } from '../domain/Purchase';
import { PURCHASE_COLUMNS, toPurchase } from './purchaseRows';

/**
 * REQ 05 (P4, P5, SOLID — S e D): compras em creditos.purchases. As transições são condicionais
 * (`WHERE status = 'PENDING'`): dois pedidos ao mesmo tempo nunca resolvem a mesma compra duas vezes.
 * O trigger creditos.guard_purchase_change garante no banco que o que foi comprado não muda.
 */
export class PostgresPurchaseRepository implements IPurchaseRepository {
  constructor(private readonly pool: Pool) {}

  public async create(p: NewPurchase): Promise<Purchase> {
    const b = p.billing;
    const res = await this.pool.query(
      `INSERT INTO creditos.purchases (
         id, organization_id, buyer_id, package_id, package_name, credits, price_per_credit_cents, total_cents,
         billing_full_name, billing_email, billing_cpf, billing_phone, billing_cep, billing_street, billing_number,
         billing_complement, billing_district, billing_city, billing_state,
         payment_method, pix_txid, pix_copy_paste, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
       RETURNING ${PURCHASE_COLUMNS}`,
      [
        uuidv4(),
        p.organizationId,
        p.buyerId,
        p.packageId,
        p.packageName,
        p.credits,
        p.pricePerCreditCents,
        p.totalCents,
        b.fullName,
        b.email,
        b.cpf,
        b.phone,
        b.cep,
        b.street,
        b.number,
        b.complement,
        b.district,
        b.city,
        b.state,
        p.paymentMethod,
        p.payment.transactionId,
        p.payment.pixCopyPaste,
        p.expiresAt,
      ]
    );
    return toPurchase(res.rows[0]);
  }

  public async findById(organizationId: string, purchaseId: string): Promise<Purchase | null> {
    const res = await this.pool.query(
      `SELECT ${PURCHASE_COLUMNS} FROM creditos.purchases WHERE id = $1 AND organization_id = $2`,
      [purchaseId, organizationId]
    );
    return res.rows.length === 0 ? null : toPurchase(res.rows[0]);
  }

  public async listByOrganization(organizationId: string, limit: number): Promise<Purchase[]> {
    const res = await this.pool.query(
      `SELECT ${PURCHASE_COLUMNS} FROM creditos.purchases
        WHERE organization_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [organizationId, limit]
    );
    return res.rows.map(toPurchase);
  }

  public async cancelIfPending(organizationId: string, purchaseId: string, userId: string, now: Date): Promise<Purchase | null> {
    const res = await this.pool.query(
      `UPDATE creditos.purchases
          SET status = 'CANCELLED', resolved_at = $4, resolved_by = $3
        WHERE id = $1 AND organization_id = $2 AND status = 'PENDING' AND expires_at > $4
        RETURNING ${PURCHASE_COLUMNS}`,
      [purchaseId, organizationId, userId, now]
    );
    return res.rows.length === 0 ? null : toPurchase(res.rows[0]);
  }

  public async expireOverdue(now: Date): Promise<number> {
    const res = await this.pool.query(
      `UPDATE creditos.purchases
          SET status = 'EXPIRED', resolved_at = expires_at
        WHERE status = 'PENDING' AND expires_at <= $1`,
      [now]
    );
    return res.rowCount ?? 0;
  }

  public async purgeBillingOfUnpaid(cutoff: Date): Promise<number> {
    const res = await this.pool.query(
      `UPDATE creditos.purchases
          SET billing_phone = NULL, billing_cep = NULL, billing_street = NULL, billing_number = NULL,
              billing_complement = NULL, billing_district = NULL, billing_city = NULL, billing_state = NULL,
              billing_purged_at = now()
        WHERE status IN ('CANCELLED', 'EXPIRED') AND billing_purged_at IS NULL AND resolved_at < $1`,
      [cutoff]
    );
    return res.rowCount ?? 0;
  }
}
