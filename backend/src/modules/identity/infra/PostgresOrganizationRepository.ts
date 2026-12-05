import { Pool } from 'pg';
import { IOrganizationRepository } from '../domain/IOrganizationRepository';

/** E-01: organizações em identidade.organizations. */
export class PostgresOrganizationRepository implements IOrganizationRepository {
  constructor(private readonly pool: Pool) {}

  public async findPersonalOrganizationId(userId: string): Promise<string | null> {
    const res = await this.pool.query(
      'SELECT id FROM identidade.organizations WHERE created_by = $1 AND personal',
      [userId]
    );
    return res.rows[0]?.id ?? null;
  }
}
