import { describe, expect, it, vi } from 'vitest';
import { GrantCreditsUseCase } from '../../src/modules/credits/usecases/GrantCreditsUseCase';
import { ICreditGrantNotifier } from '../../src/modules/credits/domain/ICreditGrantNotifier';
import { IWalletRepository } from '../../src/modules/credits/domain/IWalletRepository';
import { IdentityPaymentConfirmationNotifier } from '../../src/modules/credits/infra/IdentityPaymentConfirmationNotifier';
import { IdentityCreditGrantNotifier } from '../../src/modules/credits/infra/IdentityCreditGrantNotifier';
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
    grant: vi.fn(async (_orgId, amount, authorId, note) => ({
      balance: amount,
      entry: {
        id: 'entry-1',
        type: 'GRANT' as const,
        amount,
        recordId: null,
        reservationId: null,
        purchaseId: null,
        authorId,
        note,
        createdAt: new Date('2026-12-10T15:00:00.000Z'),
      },
    })),
  };
}

const joao = () =>
  new User({
    id: 'user-1',
    name: 'Dr. João',
    email: 'joao@escritorio.com',
    passwordHash: 'hash',
    accountType: 'lawyer',
    cpf: '12345678901',
    oab: 'BA 12345',
  });

const userRepoWith = (user: User | null) => ({ findById: vi.fn(async () => user) }) as unknown as IUserRepository;

describe('EM-02 — e-mail da concessão de créditos (creditsGranted)', () => {
  it('a concessão enfileira o aviso de concessão, com a organização e o motivo', async () => {
    const notifier: ICreditGrantNotifier = { notifyCreditsGranted: vi.fn(async () => {}) };
    const result = await new GrantCreditsUseCase(makeWalletRepo(), notifier).execute({
      organizationId: 'org-1',
      authorId: 'user-1',
      amount: 5,
      note: 'Créditos do piloto',
    });

    expect(result.balance).toBe(5);
    expect(notifier.notifyCreditsGranted).toHaveBeenCalledWith({
      userId: 'user-1',
      organizationId: 'org-1',
      amountCredits: 5,
      newBalance: 5,
      reason: 'Créditos do piloto',
      grantedAt: new Date('2026-12-10T15:00:00.000Z'),
    });
  });

  it('não desfaz o crédito se o enfileiramento do e-mail falhar (ADR 8)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const notifier: ICreditGrantNotifier = {
      notifyCreditsGranted: vi.fn(async () => {
        throw new Error('Falha temporária na fila');
      }),
    };
    const result = await new GrantCreditsUseCase(makeWalletRepo(), notifier).execute({
      organizationId: 'org-1',
      authorId: 'user-1',
      amount: 3,
      note: 'Piloto',
    });
    expect(result.balance).toBe(3);
    spy.mockRestore();
  });

  it('o adaptador enfileira creditsGranted, nunca paymentConfirmed', async () => {
    const emailQueue: IEmailQueue = { enqueue: vi.fn(async () => {}) };
    const orgs = { findById: vi.fn(async () => ({ id: 'org-1', name: 'Escritório X', personal: false, createdBy: 'user-1' })) };
    await new IdentityCreditGrantNotifier(userRepoWith(joao()), orgs, emailQueue, 'http://localhost:3000/carteira').notifyCreditsGranted({
      userId: 'user-1',
      organizationId: 'org-1',
      amountCredits: 10,
      newBalance: 20,
      reason: 'Piloto',
      grantedAt: new Date('2026-12-10T15:00:00.000Z'),
    });

    expect(emailQueue.enqueue).toHaveBeenCalledWith({
      to: 'joao@escritorio.com',
      template: 'creditsGranted',
      data: {
        name: 'Dr. João',
        organizationName: 'Escritório X',
        amountCredits: 10,
        newBalance: 20,
        reason: 'Piloto',
        grantedBy: 'Dr. João',
        grantedAt: '2026-12-10T15:00:00.000Z',
        walletUrl: 'http://localhost:3000/carteira',
      },
    });
  });

  it('organização pessoal aparece como "sua organização pessoal"; usuário apagado não enfileira', async () => {
    const emailQueue: IEmailQueue = { enqueue: vi.fn(async () => {}) };
    const orgs = { findById: vi.fn(async () => ({ id: 'org-1', name: 'Pessoal', personal: true, createdBy: 'user-1' })) };
    const data = {
      userId: 'user-1',
      organizationId: 'org-1',
      amountCredits: 1,
      newBalance: 1,
      reason: 'Teste',
      grantedAt: new Date(),
    };
    await new IdentityCreditGrantNotifier(userRepoWith(joao()), orgs, emailQueue, 'x').notifyCreditsGranted(data);
    expect((emailQueue.enqueue as any).mock.calls[0][0].data.organizationName).toBe('sua organização pessoal');

    await new IdentityCreditGrantNotifier(userRepoWith(null), orgs, emailQueue, 'x').notifyCreditsGranted(data);
    expect(emailQueue.enqueue).toHaveBeenCalledTimes(1);
  });
});

describe('REQ 07 — e-mail da compra confirmada (paymentConfirmed)', () => {
  it('IdentityPaymentConfirmationNotifier envia os dados da compra para a fila C05', async () => {
    const emailQueue: IEmailQueue = { enqueue: vi.fn(async () => {}) };
    await new IdentityPaymentConfirmationNotifier(userRepoWith(joao()), emailQueue, 'http://localhost:3000/carteira').notifyPaymentConfirmed({
      userId: 'user-1',
      purchaseId: 'compra-1',
      packageName: 'Básico',
      amountCredits: 10,
      totalCents: 5000,
      newBalance: 20,
      confirmationMethod: 'SELF_DECLARED',
      confirmedAt: new Date('2026-12-10T15:00:00.000Z'),
    });

    expect(emailQueue.enqueue).toHaveBeenCalledWith({
      to: 'joao@escritorio.com',
      template: 'paymentConfirmed',
      data: {
        name: 'Dr. João',
        purchaseId: 'compra-1',
        packageName: 'Básico',
        amountCredits: 10,
        totalCents: 5000,
        newBalance: 20,
        confirmationMethod: 'SELF_DECLARED',
        confirmedAt: '2026-12-10T15:00:00.000Z',
        walletUrl: 'http://localhost:3000/carteira',
      },
    });
  });
});
