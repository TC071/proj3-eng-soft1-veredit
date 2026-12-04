import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EmailMessage } from '../../src/modules/identity/domain/EmailMessage';
import { CryptoResetTokenService } from '../../src/modules/identity/infra/CryptoResetTokenService';
import { PostgresPasswordResetTokenRepository } from '../../src/modules/identity/infra/PostgresPasswordResetTokenRepository';
import { PostgresUserRepository } from '../../src/modules/identity/infra/PostgresUserRepository';
import { PostgresTokenRevocationList } from '../../src/modules/identity/infra/PostgresTokenRevocationList';
import { RequestPasswordResetUseCase } from '../../src/modules/identity/usecases/RequestPasswordResetUseCase';

/**
 * Testes de integração com o PostgreSQL de verdade: concorrência no pedido do link e no uso do token.
 * Só rodam com TEST_POSTGRES_DB apontando para um banco de TESTE já migrado (npm run migrate),
 * porque criam e apagam um usuário próprio. Ex.: TEST_POSTGRES_DB=veridit_teste npm test
 */
const database = process.env.TEST_POSTGRES_DB;

describe.skipIf(!database)('recuperação de senha no PostgreSQL (integração)', () => {
  let pool: Pool;
  const userId = 'teste-integracao-recuperacao';
  const email = 'integracao.recuperacao@exemplo.com';
  const tokenService = new CryptoResetTokenService();

  beforeAll(async () => {
    pool = new Pool({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database,
      user: process.env.POSTGRES_USER || 'veridit_user',
      password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
      max: 20,
    });
    await pool.query('DELETE FROM identidade.users WHERE id = $1', [userId]);
    await pool.query(
      `INSERT INTO identidade.users (id, name, email, password_hash, role, cpf)
       VALUES ($1, 'Teste de Integração', $2, 'x', 'common', '000.000.000-00')`,
      [userId, email]
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM identidade.users WHERE id = $1', [userId]); // tokens vão junto (CASCADE)
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM identidade.password_reset_tokens WHERE user_id = $1', [userId]);
  });

  async function tokenCounts() {
    const res = await pool.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE used_at IS NULL)::int AS valid
         FROM identidade.password_reset_tokens WHERE user_id = $1`,
      [userId]
    );
    return res.rows[0] as { total: number; valid: number };
  }

  it('10 pedidos simultâneos respeitam o limite de 3 por hora (S7) e deixam 1 link válido (S6)', async () => {
    const sent: EmailMessage[] = [];
    const useCase = new RequestPasswordResetUseCase(
      new PostgresUserRepository(pool),
      new PostgresPasswordResetTokenRepository(pool),
      tokenService,
      { enqueue: async (message) => void sent.push(message) },
      { resetPageUrl: 'http://localhost:3000/redefinir-senha', tokenTtlMinutes: 30, maxRequestsPerHour: 3 }
    );

    await Promise.all(Array.from({ length: 10 }, () => useCase.execute({ email })));

    expect(await tokenCounts()).toEqual({ total: 3, valid: 1 });
    expect(sent).toHaveLength(3);
  });

  it('15 usos simultâneos do mesmo token: só 1 funciona (S5)', async () => {
    const repository = new PostgresPasswordResetTokenRepository(pool);
    const { tokenHash } = tokenService.generate();
    await pool.query(
      `INSERT INTO identidade.password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES ('teste-integracao-consumo', $1, $2, now() + interval '30 minutes')`,
      [userId, tokenHash]
    );

    const results = await Promise.all(Array.from({ length: 15 }, () => repository.consume(tokenHash)));

    expect(results.filter((result) => result === userId)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(14);
  });

  it('lista de bloqueio (E-10): revoga uma vez só, consulta e apaga as entradas já expiradas', async () => {
    const list = new PostgresTokenRevocationList(pool);
    await pool.query('DELETE FROM identidade.revoked_tokens WHERE user_id = $1', [userId]);
    await pool.query(
      `INSERT INTO identidade.revoked_tokens (jti, user_id, expires_at)
       VALUES ('teste-integracao-expirado', $1, now() - interval '1 minute')`,
      [userId]
    );
    const jti = '00000000-0000-4000-8000-000000000001';
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    expect(await list.isRevoked(jti)).toBe(false);
    await list.revoke(jti, userId, expiresAt);
    await list.revoke(jti, userId, expiresAt); // de novo: não é erro
    expect(await list.isRevoked(jti)).toBe(true);
    expect(await list.isRevoked('teste-integracao-expirado')).toBe(false); // limpo no revoke
  });
});
