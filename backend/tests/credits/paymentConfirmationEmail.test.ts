import { describe, expect, it, vi } from 'vitest';
import { GrantCreditsUseCase } from '../../src/modules/credits/usecases/GrantCreditsUseCase';
import { IPaymentConfirmationNotifier } from '../../src/modules/credits/domain/IPaymentConfirmationNotifier';
import { IWalletRepository } from '../../src/modules/credits/domain/IWalletRepository';
import { IdentityPaymentConfirmationNotifier } from '../../src/modules/credits/infra/IdentityPaymentConfirmationNotifier';
import { IEmailQueue } from '../../src/modules/identity/domain/IEmailQueue';
import { IUserRepository } from '../../src/modules/identity/domain/IUserRepository';
import { User } from '../../src/modules/identity/domain/User';

function makeWalletRepo(): IWalletRepository {
  return {
    getBalance: vi.fn(),
    listEntries: vi.fn(),
    findOpenReservationId: vi.fn(),
    reserve: vi.fn(),
    confirm: vi.fn(),
    refund: vi.fn(),
    grant: vi.fn(async (orgId, amount, authorId, note) => ({
      balance: amount,
      entry: {
        id: 'entry-1',
        organizationId: orgId,
        type: 'GRANT',
        amount,
        authorId,
        note,
        createdAt: new Date('2026-12-10T15:00:00.000Z'),
      },
    })),
  };
}

describe('REQ 07 — Confirmação de pagamento/créditos por e-mail', () => {
  it('enfileira notificação após concessão de créditos', async () => {
    const walletRepo = makeWalletRepo();
    const notifier: IPaymentConfirmationNotifier = {
      notifyPaymentConfirmed: vi.fn(async () => {}),
    };

    const useCase = new GrantCreditsUseCase(walletRepo, notifier);
    const result = await useCase.execute({
      organizationId: 'org-1',
      authorId: 'user-1',
      amount: 5,
      note: 'Pagamento PIX #42',
    });

    expect(result.balance).toBe(5);
    expect(notifier.notifyPaymentConfirmed).toHaveBeenCalledWith({
      userId: 'user-1',
      amountCredits: 5,
      newBalance: 5,
      paymentReference: 'Pagamento PIX #42',
      confirmedAt: new Date('2026-12-10T15:00:00.000Z'),
    });
  });

  it('não desfaz o crédito se o enfileiramento de e-mail falhar (ADR 8)', async () => {
    const walletRepo = makeWalletRepo();
    const notifier: IPaymentConfirmationNotifier = {
      notifyPaymentConfirmed: vi.fn(async () => {
        throw new Error('Falha temporária na fila');
      }),
    };

    const useCase = new GrantCreditsUseCase(walletRepo, notifier);
    const result = await useCase.execute({
      organizationId: 'org-1',
      authorId: 'user-1',
      amount: 3,
      note: 'Pagamento Mercado Pago',
    });

    expect(result.balance).toBe(3);
  });

  it('IdentityPaymentConfirmationNotifier envia mensagem tipada para a fila C05', async () => {
    const userRepo = {
      findById: vi.fn(async () =>
        new User({
          id: 'user-1',
          name: 'Dr. João',
          email: 'joao@escritorio.com',
          passwordHash: 'hash',
          accountType: 'lawyer',
          cpf: '12345678901',
          oab: 'BA 12345',
        })
      ),
    } as unknown as IUserRepository;

    const emailQueue: IEmailQueue = { enqueue: vi.fn(async () => {}) };
    const adapter = new IdentityPaymentConfirmationNotifier(userRepo, emailQueue, 'http://localhost:3000/carteira');

    await adapter.notifyPaymentConfirmed({
      userId: 'user-1',
      amountCredits: 10,
      newBalance: 20,
      paymentReference: 'Pacote Básico',
      confirmedAt: new Date('2026-12-10T15:00:00.000Z'),
    });

    expect(emailQueue.enqueue).toHaveBeenCalledWith({
      to: 'joao@escritorio.com',
      template: 'paymentConfirmed',
      data: {
        name: 'Dr. João',
        amountCredits: 10,
        newBalance: 20,
        paymentReference: 'Pacote Básico',
        confirmedAt: '2026-12-10T15:00:00.000Z',
        walletUrl: 'http://localhost:3000/carteira',
      },
    });
  });
});
