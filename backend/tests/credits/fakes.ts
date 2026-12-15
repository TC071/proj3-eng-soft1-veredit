import { CreditPackage, ICreditPackageCatalog } from '../../src/modules/credits/domain/CreditPackage';
import { IPurchaseRepository } from '../../src/modules/credits/domain/IPurchaseRepository';
import { CreditPurchaseInput, ICreditPurchaseLedger } from '../../src/modules/credits/domain/ICreditPurchaseLedger';
import { IPaymentMethodGateway, PaymentInstructions } from '../../src/modules/credits/domain/IPaymentMethodGateway';
import { LedgerEntry, MAX_BALANCE } from '../../src/modules/credits/domain/LedgerEntry';
import { NewPurchase, Purchase } from '../../src/modules/credits/domain/Purchase';
import {
  BalanceCeilingError,
  PurchaseExpiredError,
  PurchaseNotFoundError,
  PurchaseNotPendingError,
} from '../../src/modules/credits/domain/PurchaseErrors';

/** R4: dublês em memória do módulo de créditos (princípio L: trocam as implementações do PostgreSQL). */

export const BASIC: CreditPackage = {
  id: '7a1f0000-0000-4000-8000-000000000001',
  code: 'BASIC',
  name: 'Básico',
  credits: 10,
  pricePerCreditCents: 500,
  totalCents: 5000,
  benefits: 'Para começar.',
  active: true,
};

export const PREMIUM: CreditPackage = {
  ...BASIC,
  id: '7a1f0000-0000-4000-8000-000000000003',
  code: 'PREMIUM',
  name: 'Premium',
  credits: 200,
  pricePerCreditCents: 400,
  totalCents: 80000,
};

export const VALID_BILLING = {
  fullName: '  Ana   Souza  ',
  email: 'Ana@Exemplo.com',
  phone: '(71) 98765-4321',
  cpf: '529.982.247-25',
  cep: '40170-110',
  street: 'Av. Adhemar de Barros',
  number: 's/n',
  complement: '',
  district: 'Ondina',
  city: 'Salvador',
  state: 'ba',
};

export class FakeCatalog implements ICreditPackageCatalog {
  constructor(public packages: CreditPackage[] = [BASIC, PREMIUM]) {}
  async listActive() {
    return this.packages.filter((p) => p.active);
  }
  async findActiveById(id: string) {
    return this.packages.find((p) => p.id === id && p.active) ?? null;
  }
}

let sequence = 0;
export const purchaseId = (n: number) => `9b000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Repositório em memória com as mesmas transições condicionais do PostgreSQL. */
export class InMemoryPurchaseRepository implements IPurchaseRepository {
  public items = new Map<string, Purchase>();

  async create(p: NewPurchase): Promise<Purchase> {
    const purchase: Purchase = {
      ...p,
      id: purchaseId(++sequence),
      status: 'PENDING',
      confirmationMethod: null,
      createdAt: new Date(p.expiresAt.getTime() - 30 * 60_000),
      resolvedAt: null,
      resolvedBy: null,
    };
    this.items.set(purchase.id, purchase);
    return { ...purchase };
  }

  /** Atalho dos testes: grava uma compra pronta. */
  seed(overrides: Partial<Purchase> = {}): Purchase {
    const purchase: Purchase = {
      id: purchaseId(++sequence),
      organizationId: 'org-1',
      buyerId: 'buyer',
      packageId: BASIC.id,
      packageName: 'Básico',
      credits: 10,
      pricePerCreditCents: 500,
      totalCents: 5000,
      billing: {
        fullName: 'Ana',
        email: 'ana@exemplo.com',
        cpf: '52998224725',
        phone: '71987654321',
        cep: '40170110',
        street: 'Rua',
        number: '1',
        complement: null,
        district: 'Ondina',
        city: 'Salvador',
        state: 'BA',
      },
      paymentMethod: 'PIX',
      status: 'PENDING',
      confirmationMethod: null,
      payment: { transactionId: 'TXID', pixCopyPaste: '000201...' },
      expiresAt: new Date('2026-12-15T12:30:00.000Z'),
      createdAt: new Date('2026-12-15T12:00:00.000Z'),
      resolvedAt: null,
      resolvedBy: null,
      ...overrides,
    };
    this.items.set(purchase.id, purchase);
    return purchase;
  }

  async findById(organizationId: string, id: string) {
    const p = this.items.get(id);
    return p && p.organizationId === organizationId ? { ...p } : null;
  }

  async listByOrganization(organizationId: string, limit: number) {
    return [...this.items.values()]
      .filter((p) => p.organizationId === organizationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  async cancelIfPending(organizationId: string, id: string, userId: string, now: Date) {
    const p = this.items.get(id);
    if (!p || p.organizationId !== organizationId || p.status !== 'PENDING' || p.expiresAt <= now) return null;
    Object.assign(p, { status: 'CANCELLED', resolvedAt: now, resolvedBy: userId });
    return { ...p };
  }

  async expireOverdue(now: Date) {
    let count = 0;
    for (const p of this.items.values()) {
      if (p.status === 'PENDING' && p.expiresAt <= now) {
        Object.assign(p, { status: 'EXPIRED', resolvedAt: p.expiresAt });
        count++;
      }
    }
    return count;
  }

  public purgeCutoffs: Date[] = [];
  async purgeBillingOfUnpaid(cutoff: Date) {
    this.purgeCutoffs.push(cutoff);
    let count = 0;
    for (const p of this.items.values()) {
      if ((p.status === 'CANCELLED' || p.status === 'EXPIRED') && p.resolvedAt && p.resolvedAt < cutoff && p.billing.phone) {
        Object.assign(p.billing, { phone: null, cep: null, street: null, number: null, complement: null, district: null, city: null, state: null });
        count++;
      }
    }
    return count;
  }
}

/** Livro em memória: aprova e credita como a transação do PostgreSQL (uma vez por compra). */
export class InMemoryPurchaseLedger implements ICreditPurchaseLedger {
  public balances = new Map<string, number>();
  public entries: LedgerEntry[] = [];

  constructor(private readonly purchases: InMemoryPurchaseRepository) {}

  async creditPurchase(input: CreditPurchaseInput) {
    const p = this.purchases.items.get(input.purchaseId);
    if (!p || p.organizationId !== input.organizationId) throw new PurchaseNotFoundError();
    if (p.status !== 'PENDING') throw new PurchaseNotPendingError(p.status);
    if (p.expiresAt <= input.now) throw new PurchaseExpiredError();
    const balance = this.balances.get(input.organizationId) ?? 0;
    if (balance + p.credits > MAX_BALANCE) throw new BalanceCeilingError(balance, MAX_BALANCE);
    Object.assign(p, { status: 'APPROVED', confirmationMethod: 'SELF_DECLARED', resolvedAt: input.now, resolvedBy: input.confirmedBy });
    const entry: LedgerEntry = {
      id: `e${this.entries.length + 1}`,
      type: 'PURCHASE',
      amount: p.credits,
      recordId: null,
      reservationId: null,
      purchaseId: p.id,
      authorId: input.confirmedBy,
      note: 'Compra',
      createdAt: input.now,
    };
    this.entries.push(entry);
    this.balances.set(input.organizationId, balance + p.credits);
    return { entry, balance: balance + p.credits, purchase: { ...p } };
  }
}

export class FakeGateway implements IPaymentMethodGateway {
  public readonly method = 'PIX' as const;
  public starts = 0;
  async start() {
    this.starts++;
    return { transactionId: `TX${this.starts}`, pixCopyPaste: `PIX-${this.starts}` };
  }
  async instructions(p: Pick<Purchase, 'payment' | 'totalCents'>): Promise<PaymentInstructions> {
    return { method: 'PIX', pixCopyPaste: p.payment.pixCopyPaste, qrCodeDataUrl: 'data:image/png;base64,AAA', receiverName: 'VERIDIT' };
  }
}

/** Relógio fixo, que o teste avança. */
export function fakeClock(start = '2026-12-15T12:00:00.000Z') {
  let now = new Date(start);
  const clock = () => new Date(now);
  clock.advanceMinutes = (minutes: number) => {
    now = new Date(now.getTime() + minutes * 60_000);
  };
  return clock;
}
