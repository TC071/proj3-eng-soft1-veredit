import { describe, expect, it, vi } from 'vitest';
import { IWalletRepository } from '../../src/modules/credits/domain/IWalletRepository';
import { LedgerEntry } from '../../src/modules/credits/domain/LedgerEntry';
import { CreditValidationError } from '../../src/modules/credits/domain/CreditErrors';
import { GrantCreditsUseCase } from '../../src/modules/credits/usecases/GrantCreditsUseCase';
import { ListStatementUseCase } from '../../src/modules/credits/usecases/ListStatementUseCase';
import { GetBalanceUseCase } from '../../src/modules/credits/usecases/GetBalanceUseCase';
import { CreditsController } from '../../src/modules/credits/infra/CreditsController';
import { grantCreditsSchema } from '../../src/modules/credits/infra/creditsSchemas';

const entry = (id: string, authorId: string): LedgerEntry => ({
  id, type: 'GRANT', amount: 10, recordId: null, reservationId: null, authorId, note: 'Teste', createdAt: new Date(),
});

function fakeRepo(overrides: Partial<IWalletRepository> = {}): IWalletRepository {
  return {
    getBalance: async () => 7,
    listEntries: async () => ({ entries: [] }),
    grant: async (_org, amount, authorId, note) => ({ entry: { ...entry('g1', authorId), amount, note }, balance: amount }),
    reserve: async () => { throw new Error('não usado'); },
    findOpenReservationId: async () => null,
    confirm: async () => { throw new Error('não usado'); },
    refund: async () => { throw new Error('não usado'); },
    ...overrides,
  };
}

function res() {
  const r: any = { statusCode: 200 };
  r.status = (code: number) => { r.statusCode = code; return r; };
  r.json = (body: unknown) => { r.body = body; return r; };
  return r;
}

/** E-06 (D84 a D90): concessão, extrato e respostas da API de créditos. */
describe('créditos (E-06)', () => {
  describe('concessão (D89)', () => {
    const grant = (amount: unknown, note: unknown) =>
      new GrantCreditsUseCase(fakeRepo()).execute({ organizationId: 'org', authorId: 'ana', amount, note });

    it('grava com o motivo sem espaços nas pontas', async () => {
      const result = await grant(10, '  Créditos do piloto  ');
      expect(result.entry).toMatchObject({ amount: 10, note: 'Créditos do piloto', authorId: 'ana' });
    });

    it.each([0, -1, 1.5, 10_001, '10', null])('recusa a quantidade %s', async (amount) => {
      await expect(grant(amount, 'Motivo')).rejects.toBeInstanceOf(CreditValidationError);
    });

    it.each(['', '  ab  ', 'x'.repeat(501), undefined, 5])('recusa o motivo %s', async (note) => {
      await expect(grant(10, note)).rejects.toBeInstanceOf(CreditValidationError);
    });

    it('o schema da rota aplica os mesmos limites e não aceita campos extras', () => {
      expect(grantCreditsSchema.safeParse({ amount: 10_000, note: 'abc' }).success).toBe(true);
      expect(grantCreditsSchema.safeParse({ amount: 10_001, note: 'abc' }).success).toBe(false);
      expect(grantCreditsSchema.safeParse({ amount: 5, note: 'ab' }).success).toBe(false);
      expect(grantCreditsSchema.safeParse({ amount: 5, note: 'abc', organizationId: 'outra' }).success).toBe(false);
    });
  });

  describe('extrato (D90)', () => {
    it('traz o nome de cada autor e o cursor da próxima página quando a página veio cheia', async () => {
      const repo = fakeRepo({ listEntries: async () => ({ entries: [entry('e2', 'ana'), entry('e1', 'apagado')] }) });
      const directory = { findNames: vi.fn(async () => new Map([['ana', 'Ana']])) };
      const result = await new ListStatementUseCase(repo, directory).execute('org', { limit: 2 });
      expect(result.entries.map((e) => e.author)).toEqual([{ id: 'ana', name: 'Ana' }, { id: 'apagado', name: null }]);
      expect(result.nextCursor).toBe('e1');
      expect(directory.findNames).toHaveBeenCalledWith(['ana', 'apagado']);
    });

    it('página incompleta: sem próxima página', async () => {
      const repo = fakeRepo({ listEntries: async () => ({ entries: [entry('e1', 'ana')] }) });
      const result = await new ListStatementUseCase(repo, { findNames: async () => new Map() }).execute('org', { limit: 50 });
      expect(result.nextCursor).toBeNull();
    });
  });

  describe('CreditsController', () => {
    function controller(repo = fakeRepo()) {
      return new CreditsController(
        new GetBalanceUseCase(repo),
        new ListStatementUseCase(repo, { findNames: async () => new Map() }),
        new GrantCreditsUseCase(repo)
      );
    }
    const user = { userId: 'ana', organizationId: 'org-ativa' };

    it('saldo da organização ativa', async () => {
      const r = res();
      await controller().balance({ user } as any, r);
      expect(r.body).toEqual({ organizationId: 'org-ativa', balance: 7, manualGrantEnabled: true });
    });

    it('extrato: limite e cursor inválidos na query respondem 400', async () => {
      for (const query of [{ limit: '0' }, { limit: '201' }, { limit: 'abc' }, { before: 'nao-e-uuid' }, { outro: '1' }]) {
        const r = res();
        await controller().statement({ user, query } as any, r);
        expect(r.statusCode, JSON.stringify(query)).toBe(400);
      }
    });

    it('extrato: passa o limite (padrão 50) e o cursor ao repositório', async () => {
      const listEntries = vi.fn(async () => ({ entries: [] }));
      const before = '6f1c1c3e-0b1a-4b7a-9a52-1f7f2f0c2a11';
      await controller(fakeRepo({ listEntries })).statement({ user, query: {} } as any, res());
      await controller(fakeRepo({ listEntries })).statement({ user, query: { limit: '10', before } } as any, res());
      expect(listEntries.mock.calls).toEqual([['org-ativa', { limit: 50 }], ['org-ativa', { limit: 10, before }]]);
    });

    it('concessão vai para a organização ativa, com quem concedeu: 201', async () => {
      const grant = vi.fn(fakeRepo().grant);
      const r = res();
      await controller(fakeRepo({ grant })).grant({ user, body: { amount: 5, note: 'Piloto' } } as any, r);
      expect(r.statusCode).toBe(201);
      expect(grant).toHaveBeenCalledWith('org-ativa', 5, 'ana', 'Piloto');
    });

    it('erro inesperado: 500 genérico, sem a mensagem interna', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const r = res();
      await controller(fakeRepo({ getBalance: async () => { throw new Error('relation creditos.wallets does not exist'); } }))
        .balance({ user } as any, r);
      expect(r.statusCode).toBe(500);
      expect(JSON.stringify(r.body)).not.toContain('relation');
      spy.mockRestore();
    });
  });
});
