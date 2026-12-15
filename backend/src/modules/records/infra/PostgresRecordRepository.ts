import { Pool } from 'pg';
import { IRecordRepository } from '../domain/IRecordRepository';
import { EvidenceRecord } from '../domain/EvidenceRecord';
import { AccessibleRecord, RecordActor } from '../domain/RecordActor';

const RECORD_COLUMNS =
  'r.id, r.user_id, r.target_url, r.status, r.capture_type, r.file_path, r.sha256_hash, r.server_ip, r.captured_at, ' +
  'r.http_headers, r.metadata, r.created_at, r.updated_at, r.title, r.started_at, r.finished_at, r.organization_id, r.integrity_level';

/**
 * E-05 (D80, D81): quem vê o registro, no próprio WHERE ($1 = organização ativa, $2 = usuário).
 * Da organização ativa E (capturado pelo usuário OU compartilhado com ele ou com a organização,
 * sem revogação). O compartilhamento usa os índices únicos parciais de evidence_shares.
 */
const ACCESS_CONDITION = `r.organization_id = $1 AND (
    r.user_id = $2 OR EXISTS (
      SELECT 1 FROM registros.evidence_shares s
       WHERE s.record_id = r.id AND s.revoked_at IS NULL
         AND (s.shared_with_user_id = $2 OR s.shared_with_user_id IS NULL)))`;
const ACCESS_COLUMN = `CASE WHEN r.user_id = $2 THEN 'OWNER' ELSE 'SHARED' END AS access`;

export class PostgresRecordRepository implements IRecordRepository {
  constructor(private readonly pool: Pool) {}

  public async save(record: EvidenceRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO registros.evidence_records (
        id, user_id, target_url, status, capture_type, file_path, sha256_hash, server_ip, captured_at, http_headers, metadata, created_at, updated_at, title, started_at, finished_at, organization_id, integrity_level
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [
        record.id,
        record.userId,
        record.targetUrl,
        record.status,
        record.captureType,
        record.filePath || null,
        record.sha256Hash || null,
        record.serverIp || null,
        record.capturedAt || null,
        record.httpHeaders ? JSON.stringify(record.httpHeaders) : null,
        this.serializeMetadata(record),
        record.createdAt,
        record.updatedAt,
        record.title || null,
        record.startedAt || null,
        record.finishedAt || null,
        record.organizationId,
        record.integrityLevel,
      ]
    );
  }

  public async claimForCapture(id: string, startedAt: Date, abandonedBefore: Date): Promise<EvidenceRecord | null> {
    // Um UPDATE só: entre conferir o status e mudá-lo não cabe outro pedido (D65).
    // started_at vem da aplicação, o mesmo relógio do finished_at (CHECK finished_at >= started_at).
    const res = await this.pool.query(
      `UPDATE registros.evidence_records
          SET status = 'CAPTURING', started_at = $2, finished_at = NULL
        WHERE id = $1
          AND (status IN ('PENDING', 'FAILED') OR (status = 'CAPTURING' AND started_at < $3))
        RETURNING id, user_id, target_url, status, capture_type, file_path, sha256_hash, server_ip, captured_at, http_headers, metadata, created_at, updated_at, title, started_at, finished_at, organization_id, integrity_level`,
      [id, startedAt, abandonedBefore]
    );
    return res.rows.length === 0 ? null : this.mapToDomain(res.rows[0]);
  }

  public async update(record: EvidenceRecord): Promise<void> {
    await this.pool.query(
      `UPDATE registros.evidence_records SET
        status = $1,
        file_path = $2,
        sha256_hash = $3,
        server_ip = $4,
        captured_at = $5,
        http_headers = $6,
        metadata = $7,
        updated_at = $8,
        title = $10,
        started_at = $11,
        finished_at = $12
      WHERE id = $9`,
      [
        record.status,
        record.filePath || null,
        record.sha256Hash || null,
        record.serverIp || null,
        record.capturedAt || null,
        record.httpHeaders ? JSON.stringify(record.httpHeaders) : null,
        this.serializeMetadata(record),
        record.updatedAt,
        record.id,
        record.title || null,
        record.startedAt || null,
        record.finishedAt || null,
      ]
    );
  }

  public async findById(id: string): Promise<EvidenceRecord | null> {
    const res = await this.pool.query(
      `SELECT id, user_id, target_url, status, capture_type, file_path, sha256_hash, server_ip, captured_at, http_headers, metadata, created_at, updated_at, title, started_at, finished_at, organization_id, integrity_level
       FROM registros.evidence_records WHERE id = $1`,
      [id]
    );

    if (res.rows.length === 0) return null;
    return this.mapToDomain(res.rows[0]);
  }

  public async findAccessible(recordId: string, actor: RecordActor): Promise<AccessibleRecord | null> {
    const res = await this.pool.query(
      `SELECT ${RECORD_COLUMNS}, ${ACCESS_COLUMN}
         FROM registros.evidence_records r
        WHERE ${ACCESS_CONDITION} AND r.id = $3`,
      [actor.organizationId, actor.userId, recordId]
    );
    return res.rows.length === 0 ? null : { record: this.mapToDomain(res.rows[0]), access: res.rows[0].access };
  }

  public async listAccessible(actor: RecordActor): Promise<AccessibleRecord[]> {
    const res = await this.pool.query(
      `SELECT ${RECORD_COLUMNS}, ${ACCESS_COLUMN}
         FROM registros.evidence_records r
        WHERE ${ACCESS_CONDITION}
        ORDER BY r.created_at DESC`,
      [actor.organizationId, actor.userId]
    );
    return res.rows.map((row) => ({ record: this.mapToDomain(row), access: row.access }));
  }

  /**
   * C-13: atualiza só o título e a chave internalReference de `metadata`, com operadores JSONB,
   * para não sobrescrever as outras chaves nem as colunas da prova (status, arquivo, hash).
   */
  public async updateAnnotations(
    recordId: string,
    annotations: { title?: string; internalReference?: string }
  ): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE registros.evidence_records SET
        title = $2,
        metadata = NULLIF(
          CASE WHEN $3::text IS NULL
            THEN COALESCE(metadata, '{}'::jsonb) - 'internalReference'
            ELSE COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('internalReference', $3::text)
          END,
          '{}'::jsonb
        ),
        updated_at = NOW()
      WHERE id = $1 AND status <> 'CAPTURING'`,
      [recordId, annotations.title || null, annotations.internalReference || null]
    );
    return res.rowCount === 1;
  }

  private mapToDomain(row: any): EvidenceRecord {
    return new EvidenceRecord({
      id: row.id,
      userId: row.user_id,
      organizationId: row.organization_id,
      targetUrl: row.target_url,
      status: row.status,
      captureType: row.capture_type,
      integrityLevel: row.integrity_level,
      title: row.title || undefined,
      filePath: row.file_path || undefined,
      sha256Hash: row.sha256_hash || undefined,
      serverIp: row.server_ip || undefined,
      capturedAt: row.captured_at ? new Date(row.captured_at) : undefined,
      startedAt: row.started_at ? new Date(row.started_at) : undefined,
      finishedAt: row.finished_at ? new Date(row.finished_at) : undefined,
      httpHeaders: row.http_headers ? (typeof row.http_headers === 'string' ? JSON.parse(row.http_headers) : row.http_headers) : undefined,
      ...this.parseMetadata(row.metadata),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }

  /**
   * A referência interna é guardada na coluna JSONB `metadata` (chave internalReference),
   * que já existe no schema: assim não é preciso migrar bancos já criados pelo init.sql.
   */
  private serializeMetadata(record: EvidenceRecord): string | null {
    const metadata: Record<string, any> = { ...(record.metadata || {}) };
    if (record.internalReference) metadata.internalReference = record.internalReference;
    return Object.keys(metadata).length > 0 ? JSON.stringify(metadata) : null;
  }

  private parseMetadata(raw: unknown): { metadata?: Record<string, any>; internalReference?: string } {
    if (!raw) return {};
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : (raw as Record<string, any>);
    const { internalReference, ...rest } = parsed;
    return {
      internalReference: typeof internalReference === 'string' ? internalReference : undefined,
      metadata: Object.keys(rest).length > 0 ? rest : undefined,
    };
  }
}
