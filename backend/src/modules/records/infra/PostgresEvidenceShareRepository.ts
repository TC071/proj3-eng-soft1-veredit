import { DatabaseError, Pool } from 'pg';
import { EvidenceAlreadySharedError, EvidenceShare } from '../domain/EvidenceShare';
import { IEvidenceShareRepository } from '../domain/IEvidenceShareRepository';

const SHARE_COLUMNS = 'id, record_id, shared_with_user_id, shared_by, created_at, revoked_at';

export class PostgresEvidenceShareRepository implements IEvidenceShareRepository {
  constructor(private readonly pool: Pool) {}

  public async create(input: {
    id: string;
    recordId: string;
    sharedWithUserId: string | null;
    sharedBy: string;
  }): Promise<EvidenceShare> {
    try {
      const res = await this.pool.query(
        `INSERT INTO registros.evidence_shares (id, record_id, shared_with_user_id, shared_by)
         VALUES ($1, $2, $3, $4)
         RETURNING ${SHARE_COLUMNS}`,
        [input.id, input.recordId, input.sharedWithUserId, input.sharedBy]
      );
      return toShare(res.rows[0]);
    } catch (err) {
      if (err instanceof DatabaseError && err.code === '23505') {
        throw new EvidenceAlreadySharedError(input.sharedWithUserId === null);
      }
      throw err;
    }
  }

  public async listActiveByRecord(recordId: string): Promise<EvidenceShare[]> {
    const res = await this.pool.query(
      `SELECT ${SHARE_COLUMNS}
         FROM registros.evidence_shares
        WHERE record_id = $1 AND revoked_at IS NULL
        ORDER BY created_at DESC`,
      [recordId]
    );
    return res.rows.map(toShare);
  }

  public async revoke(recordId: string, shareId: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE registros.evidence_shares
          SET revoked_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND record_id = $2 AND revoked_at IS NULL`,
      [shareId, recordId]
    );
    return res.rowCount === 1;
  }

  public async revokeAllForUserInOrganization(organizationId: string, userId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE registros.evidence_shares s
          SET revoked_at = CURRENT_TIMESTAMP
         FROM registros.evidence_records r
        WHERE s.record_id = r.id
          AND r.organization_id = $1
          AND s.shared_with_user_id = $2
          AND s.revoked_at IS NULL`,
      [organizationId, userId]
    );
    return res.rowCount ?? 0;
  }
}

function toShare(row: any): EvidenceShare {
  return {
    id: row.id,
    recordId: row.record_id,
    sharedWithUserId: row.shared_with_user_id ?? null,
    sharedBy: row.shared_by,
    createdAt: new Date(row.created_at),
    revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
  };
}
