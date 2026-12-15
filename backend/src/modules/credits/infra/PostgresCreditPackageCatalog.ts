import { Pool } from 'pg';
import { CreditPackage, ICreditPackageCatalog } from '../domain/CreditPackage';

const COLUMNS = 'id, code, name, credits, price_per_credit_cents, benefits, active';

/** REQ 05 (P1, SOLID — S): catálogo de pacotes em creditos.credit_packages. Só leitura. */
export class PostgresCreditPackageCatalog implements ICreditPackageCatalog {
  constructor(private readonly pool: Pool) {}

  public async listActive(): Promise<CreditPackage[]> {
    const res = await this.pool.query(
      `SELECT ${COLUMNS} FROM creditos.credit_packages WHERE active ORDER BY sort_order, credits`
    );
    return res.rows.map(toPackage);
  }

  public async findActiveById(packageId: string): Promise<CreditPackage | null> {
    const res = await this.pool.query(`SELECT ${COLUMNS} FROM creditos.credit_packages WHERE id = $1 AND active`, [
      packageId,
    ]);
    return res.rows.length === 0 ? null : toPackage(res.rows[0]);
  }
}

function toPackage(row: any): CreditPackage {
  const credits = Number(row.credits);
  const pricePerCreditCents = Number(row.price_per_credit_cents);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    credits,
    pricePerCreditCents,
    totalCents: credits * pricePerCreditCents,
    benefits: row.benefits,
    active: row.active,
  };
}
