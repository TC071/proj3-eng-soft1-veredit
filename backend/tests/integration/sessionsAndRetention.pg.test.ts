import { DatabaseError, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresIdentityDataRetention } from '../../src/modules/identity/infra/PostgresIdentityDataRetention';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';

/**
 * Pendências da recuperação de senha no PostgreSQL de verdade: e-mail único sem diferenciar maiúsculas (D49) e retenção de dados (D56).
 * Só roda com TEST_POSTGRES_DB (banco de TESTE já migrado).
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('e-mail único e retenção no PostgreSQL (integração)', () => {
  let pool: Pool;
  const userId = 'teste-integracao-pendencias';
  const email = 'integracao.pendencias@exemplo.com';

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
    });
    await pool.query("DELETE FROM identidade.users WHERE id IN ($1, 'teste-pendencias-duplicado')", [userId]);
    await pool.query(
      `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
       VALUES ($1, 'Teste de Pendências', $2, 'x', 'common', '11144477735')`,
      [userId, email]
    );
  });

  afterAll(async () => {
    await pool.query("DELETE FROM identidade.email_outbox WHERE id LIKE 'teste-retencao-%'");
    await pool.query("DELETE FROM identidade.users WHERE id IN ($1, 'teste-pendencias-duplicado')", [userId]);
    await pool.end();
  });

  it('e-mail com outras maiúsculas é a mesma conta: o login encontra e o banco não aceita outra (D49)', async () => {
    const users = new PostgresUserRepository(pool);
    expect((await users.findByEmailIgnoringCase('Integracao.PENDENCIAS@exemplo.com'))?.id).toBe(userId);

    // D62: o banco só guarda e-mail em minúsculas (CHECK); com outra caixa, nem chega ao índice único
    const insert = (email: string) =>
      pool
        .query(
          `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf)
           VALUES ('teste-pendencias-duplicado', 'Duplicado', $1, 'x', 'common', '12345678909')`,
          [email]
        )
        .catch((err) => err);

    const mixedCase = await insert('INTEGRACAO.pendencias@exemplo.com');
    expect(mixedCase).toBeInstanceOf(DatabaseError);
    expect(mixedCase.code).toBe('23514');

    const duplicate = await insert(email);
    expect(duplicate).toBeInstanceOf(DatabaseError);
    expect(duplicate.code).toBe('23505');
  });

  it('retenção: apaga links e e-mails enviados antigos, e mantém os recentes e os pendentes (D56)', async () => {
    await pool.query('DELETE FROM identidade.password_reset_tokens WHERE user_id = $1', [userId]);
    await pool.query(
      `INSERT INTO identidade.password_reset_tokens (id, user_id, token_hash, expires_at, used_at, requested_ip, created_at) VALUES
         ('teste-retencao-antigo', $1, repeat('a', 64), now() - interval '40 days' + interval '30 minutes', now() - interval '40 days', '10.0.0.1', now() - interval '40 days'),
         ('teste-retencao-recente', $1, repeat('b', 64), now() - interval '1 day' + interval '30 minutes', now() - interval '1 day', '10.0.0.2', now() - interval '1 day')`,
      [userId]
    );
    await pool.query(
      `INSERT INTO identidade.email_outbox (id, recipient, template, status, updated_at) VALUES
         ('teste-retencao-enviado-antigo', $1, 'passwordChanged', 'SENT', now() - interval '40 days'),
         ('teste-retencao-falhou-antigo', $1, 'passwordChanged', 'FAILED', now() - interval '40 days'),
         ('teste-retencao-pendente-antigo', $1, 'passwordChanged', 'PENDING', now() - interval '40 days'),
         ('teste-retencao-enviado-recente', $1, 'passwordChanged', 'SENT', now() - interval '1 day')`,
      [email]
    );

    const removed = await new PostgresIdentityDataRetention(pool).purge(30);
    expect(removed.passwordResetTokens).toBeGreaterThanOrEqual(1);
    expect(removed.emails).toBeGreaterThanOrEqual(2);

    const tokens = await pool.query('SELECT id FROM identidade.password_reset_tokens WHERE user_id = $1', [userId]);
    expect(tokens.rows.map((row) => row.id)).toEqual(['teste-retencao-recente']);
    const emails = await pool.query("SELECT id FROM identidade.email_outbox WHERE id LIKE 'teste-retencao-%' ORDER BY id");
    expect(emails.rows.map((row) => row.id)).toEqual(['teste-retencao-enviado-recente', 'teste-retencao-pendente-antigo']);
  });
});
