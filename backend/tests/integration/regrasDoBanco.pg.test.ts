import { DatabaseError, Pool, PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';
import { PostgresOrganizationRepository } from '../../src/modules/identity/infra/PostgresOrganizationRepository';
import { PostgresRecordRepository } from '../../src/modules/records/infra/PostgresRecordRepository';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { User } from '../../src/modules/identity/domain/User';

/**
 * E-01 (D62 a D65): cada regra que o banco garante sozinho, testada no PostgreSQL de verdade.
 * Só roda com TEST_POSTGRES_DB (banco de teste migrado).
 *
 * Cada teste roda numa transação desfeita no fim (ROLLBACK): provas concluídas e lançamentos
 * de crédito não podem ser apagados, então nada do que estes testes criam fica no banco.
 */
const database = process.env.TEST_POSTGRES_DB;

const CHECK = '23514';
const UNIQUE = '23505';
const INTEGRITY = '23000';
const SHA = 'a'.repeat(64);

describe.skipIf(!database)('regras garantidas pelo banco (integração, E-01)', () => {
  let pool: Pool;
  let client: PoolClient;

  beforeAll(() => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    client = await pool.connect();
    await client.query('BEGIN');
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
    client.release();
  });

  const sql = (text: string, params: unknown[] = []) => client.query(text, params);

  /** Executa um comando que deve falhar com o código dado, sem abortar a transação do teste. */
  async function expectError(text: string, params: unknown[], code: string): Promise<void> {
    await sql('SAVEPOINT tentativa');
    const error = await sql(text, params).catch((err) => err);
    await sql('ROLLBACK TO SAVEPOINT tentativa');
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.code).toBe(code);
  }

  /** Confere agora os triggers adiados (que normalmente rodam no COMMIT). */
  async function checkDeferred(): Promise<void> {
    await sql('SET CONSTRAINTS ALL IMMEDIATE');
    await sql('SET CONSTRAINTS ALL DEFERRED'); // volta ao normal para o resto do teste
  }

  async function expectDeferredError(code: string): Promise<void> {
    await expectError('SET CONSTRAINTS ALL IMMEDIATE', [], code);
  }

  async function insertUser(id: string, cpf: string, accountType = 'common', oab: string | null = null) {
    await sql(
      `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf, oab)
       VALUES ($1, 'Teste', $2, 'x', $3, $4, $5)`,
      [id, `${id}@exemplo.com`, accountType, cpf, oab]
    );
  }

  async function insertOrganization(id: string, createdBy: string, personal = false) {
    await sql('INSERT INTO identidade.organizations (id, name, personal, created_by) VALUES ($1, $2, $3, $4)', [
      id,
      `Organização ${id}`,
      personal,
      createdBy,
    ]);
    await sql(`INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ($1, $2, 'ADMIN')`, [id, createdBy]);
  }

  async function insertRecord(id: string, status = 'PENDING') {
    await sql(
      `INSERT INTO registros.evidence_records (id, user_id, organization_id, target_url, status)
       VALUES ($1, 'teste-e01-ana', 'teste-e01-org', 'https://exemplo.com', $2)`,
      [id, status]
    );
  }

  async function completeRecord(id: string) {
    await sql(`UPDATE registros.evidence_records SET status = 'CAPTURING', started_at = now() WHERE id = $1`, [id]);
    await sql(
      `UPDATE registros.evidence_records
          SET status = 'COMPLETED', sha256_hash = $2, file_path = 'evidence.png', captured_at = now(), finished_at = now(),
              metadata = '{"internalReference": "Processo 1", "httpStatus": 200}'
        WHERE id = $1`,
      [id, SHA]
    );
  }

  describe('usuários (D62)', () => {
    it('aceita um CPF válido só com dígitos', async () => {
      await insertUser('teste-e01-ana', '10000000019');
    });

    it.each([
      ['com pontuação', '529.982.247-25'],
      ['com dígito verificador errado', '10000000018'],
      ['com todos os dígitos iguais', '11111111111'],
    ])('recusa CPF %s', async (_caso, cpf) => {
      await expectError(
        `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf) VALUES ('teste-e01-x', 'X', 'x@exemplo.com', 'x', 'common', $1)`,
        [cpf],
        cpf.length > 11 ? '22001' : CHECK // com pontuação, nem cabe na coluna de 11
      );
    });

    it('recusa advogado sem OAB e OAB fora do formato NÚMERO/UF', async () => {
      await expectError(
        `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf) VALUES ('teste-e01-x', 'X', 'x@exemplo.com', 'x', 'lawyer', '10000000019')`,
        [],
        CHECK
      );
      await expectError(
        `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf, oab) VALUES ('teste-e01-x', 'X', 'x@exemplo.com', 'x', 'lawyer', '10000000019', '123456')`,
        [],
        CHECK
      );
      await insertUser('teste-e01-adv', '10000000019', 'lawyer', '123456/BA');
    });

    it('recusa tipo de conta desconhecido, e-mail fora do padrão e nome em branco', async () => {
      const insert = `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf) VALUES ('teste-e01-x', $1, $2, 'x', $3, '10000000019')`;
      await expectError(insert, ['X', 'x@exemplo.com', 'admin'], CHECK);
      await expectError(insert, ['X', 'X@Exemplo.com', 'common'], CHECK);
      await expectError(insert, ['X', ' x@exemplo.com', 'common'], CHECK);
      await expectError(insert, ['   ', 'x@exemplo.com', 'common'], CHECK);
    });
  });

  describe('organizações e membros (D63)', () => {
    beforeEach(async () => {
      await insertUser('teste-e01-ana', '10000000019');
      await insertUser('teste-e01-bia', '10000791989');
    });

    it('aceita uma organização com administrador', async () => {
      await insertOrganization('teste-e01-org', 'teste-e01-ana');
      await checkDeferred();
    });

    it('recusa uma organização criada sem administrador', async () => {
      await sql(`INSERT INTO identidade.organizations (id, name, created_by) VALUES ('teste-e01-org', 'Sem admin', 'teste-e01-ana')`);
      await sql(`INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ('teste-e01-org', 'teste-e01-ana', 'RECORDER')`);
      await expectDeferredError(INTEGRITY);
    });

    it('recusa remover ou rebaixar o último administrador', async () => {
      await insertOrganization('teste-e01-org', 'teste-e01-ana');
      await checkDeferred();
      await sql(`UPDATE identidade.memberships SET role = 'VIEWER' WHERE user_id = 'teste-e01-ana'`);
      await expectDeferredError(INTEGRITY);
      await sql(`DELETE FROM identidade.memberships WHERE user_id = 'teste-e01-ana'`);
      await expectDeferredError(INTEGRITY);
    });

    it('permite trocar o administrador na mesma transação', async () => {
      await insertOrganization('teste-e01-org', 'teste-e01-ana');
      await checkDeferred();
      await sql(`DELETE FROM identidade.memberships WHERE user_id = 'teste-e01-ana'`);
      await sql(`INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ('teste-e01-org', 'teste-e01-bia', 'ADMIN')`);
      await checkDeferred();
    });

    it('permite apagar a organização com os membros', async () => {
      await insertOrganization('teste-e01-org', 'teste-e01-ana');
      await checkDeferred();
      await sql(`DELETE FROM identidade.organizations WHERE id = 'teste-e01-org'`);
      await checkDeferred();
    });

    it('organização pessoal: só o criador, como ADMIN, e uma por usuário', async () => {
      await insertOrganization('teste-e01-pessoal', 'teste-e01-ana', true);
      await expectError(
        `INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ('teste-e01-pessoal', 'teste-e01-bia', 'RECORDER')`,
        [],
        INTEGRITY
      );
      await expectError(`UPDATE identidade.memberships SET role = 'VIEWER' WHERE organization_id = 'teste-e01-pessoal'`, [], INTEGRITY);
      await expectError(
        `INSERT INTO identidade.organizations (id, name, personal, created_by) VALUES ('teste-e01-pessoal-2', 'Outra', true, 'teste-e01-ana')`,
        [],
        UNIQUE
      );
    });
  });

  describe('registros (D62, D65)', () => {
    it('segue as transições de status: PENDING -> CAPTURING -> COMPLETED', async () => {
      await insertRecord('teste-e01-reg');
      await expectError(`UPDATE registros.evidence_records SET status = 'FAILED' WHERE id = 'teste-e01-reg'`, [], INTEGRITY);
      await completeRecord('teste-e01-reg');
      await expectError(`UPDATE registros.evidence_records SET status = 'CAPTURING' WHERE id = 'teste-e01-reg'`, [], INTEGRITY);
    });

    it('permite tentar de novo depois de uma falha: FAILED -> CAPTURING', async () => {
      await insertRecord('teste-e01-reg');
      await sql(`UPDATE registros.evidence_records SET status = 'CAPTURING' WHERE id = 'teste-e01-reg'`);
      await sql(`UPDATE registros.evidence_records SET status = 'FAILED' WHERE id = 'teste-e01-reg'`);
      await sql(`UPDATE registros.evidence_records SET status = 'CAPTURING' WHERE id = 'teste-e01-reg'`);
    });

    it('recusa concluir sem a prova e hash fora do formato', async () => {
      await insertRecord('teste-e01-reg', 'CAPTURING');
      await expectError(`UPDATE registros.evidence_records SET status = 'COMPLETED' WHERE id = 'teste-e01-reg'`, [], CHECK);
      await expectError(`UPDATE registros.evidence_records SET sha256_hash = $1 WHERE id = 'teste-e01-reg'`, ['A'.repeat(64)], CHECK);
    });

    it('prova concluída não muda nem é apagada; título e referência interna continuam editáveis', async () => {
      await insertRecord('teste-e01-reg');
      await completeRecord('teste-e01-reg');
      const update = (set: string) => sql(`UPDATE registros.evidence_records SET ${set} WHERE id = 'teste-e01-reg'`);

      await expectError(`UPDATE registros.evidence_records SET sha256_hash = $1 WHERE id = 'teste-e01-reg'`, ['b'.repeat(64)], INTEGRITY);
      await expectError(`UPDATE registros.evidence_records SET target_url = 'https://outro.com' WHERE id = 'teste-e01-reg'`, [], INTEGRITY);
      await expectError(
        `UPDATE registros.evidence_records SET metadata = metadata || '{"httpStatus": 404}' WHERE id = 'teste-e01-reg'`,
        [],
        INTEGRITY
      );
      await expectError(`DELETE FROM registros.evidence_records WHERE id = 'teste-e01-reg'`, [], INTEGRITY);

      await update(`title = 'Novo título'`);
      await update(`metadata = metadata || '{"internalReference": "Processo 2"}'`);
      await update(`metadata = metadata - 'internalReference'`);
    });

    it('o registro não muda de organização nem de quem capturou', async () => {
      await insertRecord('teste-e01-reg');
      await expectError(`UPDATE registros.evidence_records SET organization_id = 'outra' WHERE id = 'teste-e01-reg'`, [], INTEGRITY);
      await expectError(`UPDATE registros.evidence_records SET user_id = 'outro' WHERE id = 'teste-e01-reg'`, [], INTEGRITY);
    });

    it('compartilhamento: não com quem compartilha, sem repetir, só revogado uma vez e nunca apagado', async () => {
      await insertRecord('teste-e01-reg');
      const share = (id: string, withUser: string | null) =>
        `INSERT INTO registros.evidence_shares (id, record_id, shared_with_user_id, shared_by) VALUES ('${id}', 'teste-e01-reg', ${
          withUser ? `'${withUser}'` : 'NULL'
        }, 'teste-e01-ana')`;

      await expectError(share('teste-e01-c0', 'teste-e01-ana'), [], CHECK);
      await sql(share('teste-e01-c1', 'teste-e01-bia'));
      await sql(share('teste-e01-c2', null));
      await expectError(share('teste-e01-c3', 'teste-e01-bia'), [], UNIQUE);
      await expectError(share('teste-e01-c3', null), [], UNIQUE);

      await sql(`UPDATE registros.evidence_shares SET revoked_at = now() WHERE id = 'teste-e01-c1'`);
      await expectError(`UPDATE registros.evidence_shares SET revoked_at = now() + interval '1 day' WHERE id = 'teste-e01-c1'`, [], INTEGRITY);
      await expectError(`UPDATE registros.evidence_shares SET shared_by = 'outro' WHERE id = 'teste-e01-c2'`, [], INTEGRITY);
      await expectError(`DELETE FROM registros.evidence_shares WHERE id = 'teste-e01-c2'`, [], INTEGRITY);
      await sql(share('teste-e01-c4', 'teste-e01-bia')); // depois de revogado, pode compartilhar de novo
    });
  });

  describe('carteira e extrato de créditos (D64)', () => {
    const balance = async () =>
      (await sql(`SELECT balance FROM creditos.wallets WHERE id = 'teste-e01-cart'`)).rows[0].balance as number;
    const entry = (id: string, type: string, amount: number, recordId: string | null) =>
      sql(
        `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, record_id, author_id) VALUES ($1, 'teste-e01-cart', $2, $3, $4, 'teste-e01-ana')`,
        [id, type, amount, recordId]
      );
    const entryError = async (id: string, type: string, amount: number, recordId: string | null, code: string) =>
      expectError(
        `INSERT INTO creditos.ledger_entries (id, wallet_id, type, amount, record_id, author_id) VALUES ($1, 'teste-e01-cart', $2, $3, $4, 'teste-e01-ana')`,
        [id, type, amount, recordId],
        code
      );

    beforeEach(async () => {
      await sql(`INSERT INTO creditos.wallets (id, organization_id) VALUES ('teste-e01-cart', 'teste-e01-org')`);
    });

    it('a carteira nasce com saldo 0 e o saldo só muda por lançamentos', async () => {
      await expectError(`INSERT INTO creditos.wallets (id, organization_id, balance) VALUES ('teste-e01-c2', 'outra', 5)`, [], INTEGRITY);
      await expectError(`UPDATE creditos.wallets SET balance = 100 WHERE id = 'teste-e01-cart'`, [], INTEGRITY);
      await expectError(`UPDATE creditos.wallets SET organization_id = 'outra' WHERE id = 'teste-e01-cart'`, [], INTEGRITY);
      await expectError(`INSERT INTO creditos.wallets (id, organization_id) VALUES ('teste-e01-c2', 'teste-e01-org')`, [], UNIQUE);
      await entry('teste-e01-l1', 'GRANT', 10, null);
      expect(await balance()).toBe(10);
    });

    it('reserva, confirma e estorna seguindo as regras', async () => {
      await entry('teste-e01-l1', 'GRANT', 10, null);
      await entry('teste-e01-l2', 'RESERVE', -3, 'reg-1');
      expect(await balance()).toBe(7);
      await entryError('teste-e01-l3', 'RESERVE', -3, 'reg-1', UNIQUE); // uma reserva por registro
      await entryError('teste-e01-l3', 'CONFIRM', 0, 'reg-2', INTEGRITY); // sem reserva
      await entryError('teste-e01-l3', 'REFUND', 2, 'reg-1', INTEGRITY); // estorno diferente do reservado
      await entry('teste-e01-l3', 'REFUND', 3, 'reg-1');
      expect(await balance()).toBe(10);
      await entryError('teste-e01-l4', 'CONFIRM', 0, 'reg-1', UNIQUE); // já concluído (estornado)
    });

    it('recusa reserva sem saldo, sinais trocados e GRANT ligado a registro', async () => {
      await entry('teste-e01-l1', 'GRANT', 2, null);
      await entryError('teste-e01-l2', 'RESERVE', -3, 'reg-1', CHECK);
      await entryError('teste-e01-l2', 'RESERVE', 3, 'reg-1', CHECK);
      await entryError('teste-e01-l2', 'GRANT', -1, null, CHECK);
      await entryError('teste-e01-l2', 'GRANT', 1, 'reg-1', CHECK);
      await entryError('teste-e01-l2', 'RESERVE', -1, null, CHECK);
    });

    it('lançamentos não mudam nem são apagados', async () => {
      await entry('teste-e01-l1', 'GRANT', 10, null);
      await expectError(`UPDATE creditos.ledger_entries SET amount = 1000 WHERE id = 'teste-e01-l1'`, [], INTEGRITY);
      await expectError(`DELETE FROM creditos.ledger_entries WHERE id = 'teste-e01-l1'`, [], INTEGRITY);
      await expectError('TRUNCATE creditos.ledger_entries', [], INTEGRITY);
    });
  });
});

/** E-01.4 e E-01.5: cadastro cria a organização pessoal; a captura pega o registro de forma atômica. */
describe.skipIf(!database)('cadastro e captura com organização (integração, E-01)', () => {
  let pool: Pool;
  const userId = 'teste-e01-cadastro';
  const recordId = 'teste-e01-captura';

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  async function cleanup() {
    await pool.query('DELETE FROM registros.evidence_records WHERE id = $1', [recordId]);
    await pool.query('DELETE FROM identidade.organizations WHERE created_by = $1', [userId]);
    await pool.query('DELETE FROM identidade.users WHERE id = $1', [userId]);
  }

  it('o cadastro cria o usuário, a organização pessoal e o usuário como ADMIN, numa transação', async () => {
    const users = new PostgresUserRepository(pool);
    const user = new User({
      id: userId,
      name: 'Cadastro E-01',
      email: 'teste.e01.cadastro@exemplo.com',
      passwordHash: 'x',
      accountType: 'lawyer',
      cpf: '10001583816',
      oab: '1234/BA',
    });
    await users.saveWithPersonalOrganization(user, {
      id: 'teste-e01-org-pessoal',
      name: user.name,
      personal: true,
      createdBy: userId,
    });

    expect((await users.findByCpf('10001583816'))?.accountType).toBe('lawyer');
    expect(await new PostgresOrganizationRepository(pool).findPersonalOrganizationId(userId)).toBe('teste-e01-org-pessoal');
    const membership = await pool.query('SELECT role FROM identidade.memberships WHERE user_id = $1', [userId]);
    expect(membership.rows).toEqual([{ role: 'ADMIN' }]);
  });

  it('o cadastro que falha não deixa a organização para trás', async () => {
    const users = new PostgresUserRepository(pool);
    const duplicate = new User({
      id: 'teste-e01-cadastro-2',
      name: 'Duplicado',
      email: 'teste.e01.cadastro@exemplo.com', // e-mail já usado
      passwordHash: 'x',
      accountType: 'common',
      cpf: '10002375753',
    });
    await expect(
      users.saveWithPersonalOrganization(duplicate, { id: 'teste-e01-org-2', name: 'Duplicado', personal: true, createdBy: duplicate.id })
    ).rejects.toThrow();
    const orgs = await pool.query(`SELECT 1 FROM identidade.organizations WHERE id = 'teste-e01-org-2'`);
    expect(orgs.rowCount).toBe(0);
  });

  it('a captura só pega um registro PENDING ou FAILED, e uma vez só (D65)', async () => {
    const records = new PostgresRecordRepository(pool);
    await records.save(
      new EvidenceRecord({
        id: recordId,
        userId,
        organizationId: 'teste-e01-org-pessoal',
        targetUrl: 'https://exemplo.com',
        status: 'PENDING',
        captureType: 'SCREENSHOT',
        title: 'Captura',
      })
    );
    expect((await records.findById(recordId))?.organizationId).toBe('teste-e01-org-pessoal');

    const [first, second] = await Promise.all([records.claimForCapture(recordId), records.claimForCapture(recordId)]);
    const claimed = [first, second].filter(Boolean);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.status).toBe('CAPTURING');
    expect(claimed[0]?.startedAt).toBeInstanceOf(Date);
  });
});
