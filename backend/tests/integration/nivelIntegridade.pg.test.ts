import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresRecordRepository } from '../../src/modules/records/infra/PostgresRecordRepository';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';

/**
 * D116: coluna integrity_level de registros.evidence_records (migração 1797390000000).
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('nível de integridade no PostgreSQL (integração, D116)', () => {
  let pool: Pool;
  let records: PostgresRecordRepository;
  const id = (n: string) => `d1160000-0000-4000-8000-${n.padStart(12, '0')}`;
  const org = id('1');
  const user = id('a');

  async function cleanup() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query('DELETE FROM registros.evidence_records WHERE organization_id = $1', [org]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const newRecord = (n: string, captureType: 'SCREENSHOT' | 'VIDEO', integrityLevel?: 'HIGH' | 'LOW') =>
    new EvidenceRecord({
      id: id(n),
      userId: user,
      organizationId: org,
      targetUrl: 'https://exemplo.com',
      status: 'PENDING',
      captureType,
      integrityLevel,
      title: `Registro ${n}`,
    });

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    records = new PostgresRecordRepository(pool);
    await cleanup();
  });

  beforeEach(cleanup);

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('a coluna existe com padrão HIGH e só aceita HIGH ou LOW', async () => {
    const column = await pool.query(
      `SELECT column_default, is_nullable FROM information_schema.columns
        WHERE table_schema = 'registros' AND table_name = 'evidence_records' AND column_name = 'integrity_level'`
    );
    expect(column.rows[0].is_nullable).toBe('NO');
    expect(column.rows[0].column_default).toContain('HIGH');

    await expect(
      pool.query(
        `INSERT INTO registros.evidence_records (id, user_id, organization_id, target_url, status, capture_type, integrity_level, created_at, updated_at)
         VALUES ($1, $2, $3, 'https://exemplo.com', 'PENDING', 'SCREENSHOT', 'MID', NOW(), NOW())`,
        [id('x'), user, org]
      )
    ).rejects.toThrow(/ck_records_integrity_level/);
  });

  it('o repositório grava e lê o nível nas quatro combinações', async () => {
    const combos = [
      ['1', 'SCREENSHOT', 'HIGH'],
      ['2', 'SCREENSHOT', 'LOW'],
      ['3', 'VIDEO', 'HIGH'],
      ['4', 'VIDEO', 'LOW'],
    ] as const;
    for (const [n, type, level] of combos) await records.save(newRecord(n, type, level));
    for (const [n, , level] of combos) expect((await records.findById(id(n)))?.integrityLevel).toBe(level);
    const listed = await records.listAccessible({ userId: user, organizationId: org });
    expect(listed.map((a) => a.record.integrityLevel).sort()).toEqual(['HIGH', 'HIGH', 'LOW', 'LOW']);
  });

  it('num registro concluído o nível não muda; num pendente, o banco não impede', async () => {
    await records.save(newRecord('5', 'SCREENSHOT', 'HIGH'));
    await pool.query(`UPDATE registros.evidence_records SET integrity_level = 'LOW' WHERE id = $1`, [id('5')]);
    await pool.query(`UPDATE registros.evidence_records SET integrity_level = 'HIGH' WHERE id = $1`, [id('5')]);

    const claimed = await records.claimForCapture(id('5'), new Date(), new Date(Date.now() - 600_000));
    claimed!.markAsCompleted('/tmp/x.png', 'a'.repeat(64), '203.0.113.1', new Date(), {});
    await records.update(claimed!);

    await expect(
      pool.query(`UPDATE registros.evidence_records SET integrity_level = 'LOW' WHERE id = $1`, [id('5')])
    ).rejects.toThrow(/não pode ser alterada/);
  });
});
