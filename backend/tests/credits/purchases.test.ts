import { describe, expect, it, vi } from 'vitest';
import { parseBillingDetails } from '../../src/modules/credits/domain/BillingDetails';
import { effectiveStatus } from '../../src/modules/credits/domain/Purchase';
import {
  BalanceCeilingError,
  BillingValidationError,
  PackageNotFoundError,
  PurchaseExpiredError,
  PurchaseNotFoundError,
  PurchaseNotPendingError,
} from '../../src/modules/credits/domain/PurchaseErrors';
import { IPaymentConfirmationNotifier } from '../../src/modules/credits/domain/IPaymentConfirmationNotifier';
import { ListCreditPackagesUseCase } from '../../src/modules/credits/usecases/ListCreditPackagesUseCase';
import { CreatePurchaseUseCase } from '../../src/modules/credits/usecases/CreatePurchaseUseCase';
import { GetPurchaseUseCase } from '../../src/modules/credits/usecases/GetPurchaseUseCase';
import { ConfirmPurchaseUseCase } from '../../src/modules/credits/usecases/ConfirmPurchaseUseCase';
import { CancelPurchaseUseCase } from '../../src/modules/credits/usecases/CancelPurchaseUseCase';
import { ExpirePurchasesUseCase } from '../../src/modules/credits/usecases/ExpirePurchasesUseCase';
import { ListPurchasesUseCase } from '../../src/modules/credits/usecases/ListPurchasesUseCase';
import { PurchaseActor } from '../../src/modules/credits/usecases/purchaseView';
import { PurchasesController } from '../../src/modules/credits/infra/PurchasesController';
import { requireManualGrantEnabled } from '../../src/modules/credits/infra/requireManualGrantEnabled';
import { createPurchaseSchema } from '../../src/modules/credits/infra/creditsSchemas';
import { MAX_BALANCE } from '../../src/modules/credits/domain/LedgerEntry';
import {
  BASIC,
  FakeCatalog,
  FakeGateway,
  fakeClock,
  InMemoryPurchaseLedger,
  InMemoryPurchaseRepository,
  PREMIUM,
  VALID_BILLING,
} from './fakes';

const buyer: PurchaseActor = { userId: 'buyer', organizationId: 'org-1', isOrganizationAdmin: true };
const otherAdmin: PurchaseActor = { userId: 'admin-2', organizationId: 'org-1', isOrganizationAdmin: true };
const recorder: PurchaseActor = { userId: 'recorder', organizationId: 'org-1', isOrganizationAdmin: false };
const otherOrg: PurchaseActor = { userId: 'buyer', organizationId: 'org-2', isOrganizationAdmin: true };
/** O comprador que deixou de ser administrador (ou foi rebaixado) continua sendo o comprador. */
const demotedBuyer: PurchaseActor = { userId: 'buyer', organizationId: 'org-1', isOrganizationAdmin: false };

function setup(options: { balance?: number } = {}) {
  const clock = fakeClock();
  const repo = new InMemoryPurchaseRepository();
  const ledger = new InMemoryPurchaseLedger(repo);
  const gateway = new FakeGateway();
  const catalog = new FakeCatalog();
  const notifier: IPaymentConfirmationNotifier = { notifyPaymentConfirmed: vi.fn(async () => {}) };
  const wallet = { getBalance: vi.fn(async () => options.balance ?? 0) };
  return {
    clock,
    repo,
    ledger,
    gateway,
    catalog,
    notifier,
    wallet,
    create: new CreatePurchaseUseCase(catalog, repo, wallet, gateway, { expirationMinutes: 30 }, clock),
    get: new GetPurchaseUseCase(repo, gateway, clock),
    confirm: new ConfirmPurchaseUseCase(repo, ledger, notifier, clock),
    cancel: new CancelPurchaseUseCase(repo, clock),
  };
}

describe('faturamento (Apêndice A)', () => {
  it('normaliza CPF, CEP, telefone, UF, e-mail e espaços', () => {
    expect(parseBillingDetails(VALID_BILLING)).toEqual({
      fullName: 'Ana Souza',
      email: 'ana@exemplo.com',
      phone: '71987654321',
      cpf: '52998224725',
      cep: '40170110',
      street: 'Av. Adhemar de Barros',
      number: 's/n',
      complement: null,
      district: 'Ondina',
      city: 'Salvador',
      state: 'BA',
    });
  });

  it.each([
    ['cpf', '529.982.247-24'],
    ['cpf', '111.111.111-11'],
    ['cpf', 'abc'],
    ['cep', '40170-11A'],
    ['cep', '4017011'],
    ['state', 'XX'],
    ['phone', '1234'],
    ['phone', '(71) 9876-ABCD'],
    ['email', 'sem-arroba'],
    ['fullName', 'A'],
    ['fullName', 'x'.repeat(121)],
    ['street', 'x'.repeat(121)],
    ['city', ''],
    ['number', undefined],
    ['complement', 'x'.repeat(61)],
  ])('recusa %s = %s, apontando o campo', (field, value) => {
    const err = (() => {
      try {
        parseBillingDetails({ ...VALID_BILLING, [field]: value });
      } catch (e) {
        return e;
      }
    })() as BillingValidationError;
    expect(err).toBeInstanceOf(BillingValidationError);
    expect(err.field).toBe(field);
  });

  it('o schema da rota só confere a forma: recusa campos extras e textos enormes', () => {
    const body = { packageId: BASIC.id, billing: VALID_BILLING };
    expect(createPurchaseSchema.safeParse(body).success).toBe(true);
    expect(createPurchaseSchema.safeParse({ ...body, organizationId: 'outra' }).success).toBe(false);
    expect(createPurchaseSchema.safeParse({ ...body, billing: { ...VALID_BILLING, extra: '1' } }).success).toBe(false);
    expect(createPurchaseSchema.safeParse({ ...body, billing: { ...VALID_BILLING, city: 'x'.repeat(10_000) } }).success).toBe(false);
    expect(createPurchaseSchema.safeParse({ ...body, packageId: 'nao-e-uuid' }).success).toBe(false);
  });
});

describe('pacotes (REQ 05, P1)', () => {
  it('lista só os ativos', async () => {
    const catalog = new FakeCatalog([BASIC, { ...PREMIUM, active: false }]);
    expect((await new ListCreditPackagesUseCase(catalog).execute()).map((p) => p.code)).toEqual(['BASIC']);
  });
});

describe('criar a compra (REQ 05 e 06)', () => {
  it('cria PENDING com a cópia do pacote, a validade e as instruções do PIX', async () => {
    const s = setup();
    const view = await s.create.execute({ organizationId: 'org-1', buyerId: 'buyer', packageId: BASIC.id, billing: VALID_BILLING });
    expect(view).toMatchObject({
      status: 'PENDING',
      packageName: 'Básico',
      credits: 10,
      pricePerCreditCents: 500,
      totalCents: 5000,
      paymentMethod: 'PIX',
      confirmationMethod: null,
      buyerId: 'buyer',
      expiresAt: '2026-12-15T12:30:00.000Z',
      payment: { method: 'PIX', pixCopyPaste: 'PIX-1', qrCodeDataUrl: 'data:image/png;base64,AAA' },
    });
    expect(view.number).toBe(view.id.substring(0, 8));
    // A resposta não devolve CPF, telefone nem endereço (P5)
    expect(JSON.stringify(view)).not.toContain('52998224725');
    expect(JSON.stringify(view)).not.toContain('71987654321');
    // O faturamento normalizado foi guardado (comprovante)
    expect(s.repo.items.get(view.id)!.billing.cpf).toBe('52998224725');
  });

  it('mudar o catálogo depois não muda a compra (cópia do pacote)', async () => {
    const s = setup();
    const view = await s.create.execute({ organizationId: 'org-1', buyerId: 'buyer', packageId: BASIC.id, billing: VALID_BILLING });
    s.catalog.packages[0] = { ...BASIC, name: 'Básico 2', pricePerCreditCents: 999, totalCents: 9990 };
    expect((await s.get.execute(buyer, view.id)).totalCents).toBe(5000);
  });

  it('pacote desativado entre a tela e o envio: PackageNotFoundError, sem gerar PIX', async () => {
    const s = setup();
    s.catalog.packages = [{ ...BASIC, active: false }];
    await expect(
      s.create.execute({ organizationId: 'org-1', buyerId: 'buyer', packageId: BASIC.id, billing: VALID_BILLING })
    ).rejects.toBeInstanceOf(PackageNotFoundError);
    expect(s.gateway.starts).toBe(0);
  });

  it('faturamento inválido: BillingValidationError, sem gravar nada', async () => {
    const s = setup();
    await expect(
      s.create.execute({ organizationId: 'org-1', buyerId: 'buyer', packageId: BASIC.id, billing: { ...VALID_BILLING, cpf: '123' } })
    ).rejects.toBeInstanceOf(BillingValidationError);
    expect(s.repo.items.size).toBe(0);
  });

  it('compra que levaria o saldo acima do teto (D89): recusada na criação', async () => {
    const s = setup({ balance: MAX_BALANCE - 100 });
    await expect(
      s.create.execute({ organizationId: 'org-1', buyerId: 'buyer', packageId: PREMIUM.id, billing: VALID_BILLING })
    ).rejects.toBeInstanceOf(BalanceCeilingError);
    expect(s.repo.items.size).toBe(0);
  });
});

describe('consultar a compra', () => {
  it('o comprador e outro administrador veem; outro membro e outra organização recebem 404', async () => {
    const s = setup();
    const p = s.repo.seed();
    expect((await s.get.execute(buyer, p.id)).payment?.pixCopyPaste).toBe('000201...');
    expect((await s.get.execute(otherAdmin, p.id)).id).toBe(p.id);
    expect((await s.get.execute(demotedBuyer, p.id)).id).toBe(p.id);
    await expect(s.get.execute(recorder, p.id)).rejects.toBeInstanceOf(PurchaseNotFoundError);
    await expect(s.get.execute(otherOrg, p.id)).rejects.toBeInstanceOf(PurchaseNotFoundError);
  });

  it('pendente vencida aparece como EXPIRED, sem instruções de pagamento', async () => {
    const s = setup();
    const p = s.repo.seed();
    s.clock.advanceMinutes(30);
    const view = await s.get.execute(buyer, p.id);
    expect(view.status).toBe('EXPIRED');
    expect(view.payment).toBeNull();
    expect(effectiveStatus(p, new Date('2026-12-15T12:29:59.999Z'))).toBe('PENDING');
  });
});

describe('"Já paguei" (ConfirmPurchaseUseCase)', () => {
  it('aprova, credita uma vez e avisa o comprador, mesmo quando outro administrador confirma', async () => {
    const s = setup();
    const p = s.repo.seed();
    const result = await s.confirm.execute(otherAdmin, p.id);
    expect(result.balance).toBe(10);
    expect(result.purchase).toMatchObject({ status: 'APPROVED', confirmationMethod: 'SELF_DECLARED', payment: null });
    expect(result.entry).toMatchObject({ type: 'PURCHASE', amount: 10, purchaseId: p.id, authorId: 'admin-2' });
    expect(s.notifier.notifyPaymentConfirmed).toHaveBeenCalledWith({
      userId: 'buyer',
      purchaseId: p.id,
      packageName: 'Básico',
      amountCredits: 10,
      totalCents: 5000,
      newBalance: 10,
      confirmationMethod: 'SELF_DECLARED',
      confirmedAt: new Date('2026-12-15T12:00:00.000Z'),
    });
  });

  it('duplo clique: o segundo recebe 409 e nada é creditado de novo', async () => {
    const s = setup();
    const p = s.repo.seed();
    await s.confirm.execute(buyer, p.id);
    await expect(s.confirm.execute(buyer, p.id)).rejects.toBeInstanceOf(PurchaseNotPendingError);
    expect(s.ledger.entries).toHaveLength(1);
    expect(s.ledger.balances.get('org-1')).toBe(10);
    expect(s.notifier.notifyPaymentConfirmed).toHaveBeenCalledTimes(1);
  });

  it('dois pedidos ao mesmo tempo: um credita, o outro recebe 409', async () => {
    const s = setup();
    const p = s.repo.seed();
    const results = await Promise.allSettled([s.confirm.execute(buyer, p.id), s.confirm.execute(otherAdmin, p.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(PurchaseNotPendingError);
    expect(s.ledger.entries).toHaveLength(1);
  });

  it('depois de cancelar: 409, nada muda', async () => {
    const s = setup();
    const p = s.repo.seed();
    await s.cancel.execute(buyer, p.id);
    const err = await s.confirm.execute(buyer, p.id).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseNotPendingError);
    expect(err.status).toBe('CANCELLED');
    expect(s.ledger.entries).toHaveLength(0);
  });

  it('compra vencida: PurchaseExpiredError ("A compra expirou; faça uma nova")', async () => {
    const s = setup();
    const p = s.repo.seed();
    s.clock.advanceMinutes(31);
    const err = await s.confirm.execute(buyer, p.id).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseExpiredError);
    expect(err.message).toBe('A compra expirou; faça uma nova.');
    expect(s.ledger.entries).toHaveLength(0);
  });

  it('outro membro sem ser administrador, ou outra organização: 404', async () => {
    const s = setup();
    const p = s.repo.seed();
    await expect(s.confirm.execute(recorder, p.id)).rejects.toBeInstanceOf(PurchaseNotFoundError);
    await expect(s.confirm.execute(otherOrg, p.id)).rejects.toBeInstanceOf(PurchaseNotFoundError);
    expect(s.ledger.entries).toHaveLength(0);
  });

  it('teto do saldo atingido depois da criação: 409 e a compra continua pendente', async () => {
    const s = setup();
    const p = s.repo.seed();
    s.ledger.balances.set('org-1', MAX_BALANCE - 5);
    await expect(s.confirm.execute(buyer, p.id)).rejects.toBeInstanceOf(BalanceCeilingError);
    expect(s.repo.items.get(p.id)!.status).toBe('PENDING');
  });

  it('falha ao enfileirar o e-mail não desfaz o crédito', async () => {
    const s = setup();
    const p = s.repo.seed();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (s.notifier.notifyPaymentConfirmed as any).mockRejectedValueOnce(new Error('fila fora do ar'));
    const result = await s.confirm.execute(buyer, p.id);
    expect(result.balance).toBe(10);
    // O log tem só o número da compra, sem dados pessoais
    expect(spy.mock.calls[0][0]).toContain(p.id);
    expect(JSON.stringify(spy.mock.calls)).not.toContain('52998224725');
    spy.mockRestore();
  });
});

describe('"Cancelar" (CancelPurchaseUseCase)', () => {
  it('PENDING -> CANCELLED, sem crédito', async () => {
    const s = setup();
    const p = s.repo.seed();
    const view = await s.cancel.execute(buyer, p.id);
    expect(view.status).toBe('CANCELLED');
    expect(s.ledger.entries).toHaveLength(0);
  });

  it('já aprovada: 409', async () => {
    const s = setup();
    const p = s.repo.seed();
    await s.confirm.execute(buyer, p.id);
    const err = await s.cancel.execute(buyer, p.id).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseNotPendingError);
    expect(err.status).toBe('APPROVED');
    expect(s.ledger.balances.get('org-1')).toBe(10);
  });

  it('perdeu a corrida para um "Já paguei": 409 com o estado novo', async () => {
    const s = setup();
    const p = s.repo.seed();
    const original = s.repo.cancelIfPending.bind(s.repo);
    s.repo.cancelIfPending = async (...args) => {
      await s.ledger.creditPurchase({ organizationId: 'org-1', purchaseId: p.id, confirmedBy: 'admin-2', now: s.clock() });
      return original(...args);
    };
    const err = await s.cancel.execute(buyer, p.id).catch((e) => e);
    expect(err).toBeInstanceOf(PurchaseNotPendingError);
    expect(err.status).toBe('APPROVED');
  });

  it('vencida: 409; outro membro: 404', async () => {
    const s = setup();
    const p = s.repo.seed();
    await expect(s.cancel.execute(recorder, p.id)).rejects.toBeInstanceOf(PurchaseNotFoundError);
    s.clock.advanceMinutes(45);
    await expect(s.cancel.execute(buyer, p.id)).rejects.toBeInstanceOf(PurchaseExpiredError);
  });
});

describe('expiração e retenção (P4, P5)', () => {
  it('marca as pendentes vencidas e apaga telefone e endereço das não aprovadas antigas', async () => {
    const clock = fakeClock('2026-12-15T12:00:00.000Z');
    const repo = new InMemoryPurchaseRepository();
    const vencida = repo.seed({ expiresAt: new Date('2026-12-15T11:59:00.000Z') });
    const valendo = repo.seed({ expiresAt: new Date('2026-12-15T12:10:00.000Z') });
    const antiga = repo.seed({ status: 'CANCELLED', resolvedAt: new Date('2026-11-01T00:00:00.000Z') });
    const aprovadaAntiga = repo.seed({
      status: 'APPROVED',
      confirmationMethod: 'SELF_DECLARED',
      resolvedAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    const result = await new ExpirePurchasesUseCase(repo, { retentionDays: 30 }, clock).execute();

    expect(result).toEqual({ expired: 1, billingPurged: 1 });
    expect(repo.items.get(vencida.id)!.status).toBe('EXPIRED');
    expect(repo.items.get(valendo.id)!.status).toBe('PENDING');
    expect(repo.items.get(antiga.id)!.billing).toMatchObject({ phone: null, street: null, cpf: '52998224725' });
    expect(repo.items.get(aprovadaAntiga.id)!.billing.phone).toBe('71987654321');
    expect(repo.purgeCutoffs[0].toISOString()).toBe('2026-11-15T12:00:00.000Z');
  });

  it('lista as compras da organização com o estado efetivo', async () => {
    const clock = fakeClock();
    const repo = new InMemoryPurchaseRepository();
    repo.seed();
    repo.seed({ organizationId: 'org-2' });
    clock.advanceMinutes(60);
    const list = await new ListPurchasesUseCase(repo, clock).execute('org-1');
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('EXPIRED');
  });
});

describe('trava da concessão manual (P3)', () => {
  function run(enabled: boolean) {
    const r: any = {};
    r.status = vi.fn(() => r);
    r.json = vi.fn(() => r);
    const next = vi.fn();
    requireManualGrantEnabled(enabled)({} as any, r, next);
    return { r, next };
  }

  it('desligada: 403 MANUAL_GRANT_DISABLED, sem chegar ao caso de uso', () => {
    const { r, next } = run(false);
    expect(r.status).toHaveBeenCalledWith(403);
    expect(r.json.mock.calls[0][0].code).toBe('MANUAL_GRANT_DISABLED');
    expect(next).not.toHaveBeenCalled();
  });

  it('ligada: segue para a rota', () => {
    const { r, next } = run(true);
    expect(next).toHaveBeenCalled();
    expect(r.status).not.toHaveBeenCalled();
  });
});

describe('PurchasesController (só traduz HTTP)', () => {
  function res() {
    const r: any = { statusCode: 200 };
    r.status = (code: number) => {
      r.statusCode = code;
      return r;
    };
    r.json = (body: unknown) => {
      r.body = body;
      return r;
    };
    return r;
  }

  function controller() {
    const s = setup();
    const c = new PurchasesController(
      new ListCreditPackagesUseCase(s.catalog),
      s.create,
      s.get,
      s.confirm,
      s.cancel,
      new ListPurchasesUseCase(s.repo, s.clock)
    );
    return { s, c };
  }
  const adminUser = { userId: 'buyer', organizationId: 'org-1', organizationRole: 'ADMIN' };
  const recorderUser = { userId: 'recorder', organizationId: 'org-1', organizationRole: 'RECORDER' };

  it('criar: 201 na organização ativa, com quem comprou', async () => {
    const { s, c } = controller();
    const r = res();
    await c.create({ user: adminUser, body: { packageId: BASIC.id, billing: VALID_BILLING } } as any, r);
    expect(r.statusCode).toBe(201);
    expect(s.repo.items.get(r.body.purchase.id)).toMatchObject({ organizationId: 'org-1', buyerId: 'buyer' });
  });

  it('faturamento inválido: 400 com o campo; pacote inexistente: 404', async () => {
    const { c } = controller();
    const r1 = res();
    await c.create({ user: adminUser, body: { packageId: BASIC.id, billing: { ...VALID_BILLING, state: 'ZZ' } } } as any, r1);
    expect(r1.statusCode).toBe(400);
    expect(r1.body.fields).toHaveProperty('billing.state');
    const r2 = res();
    await c.create({ user: adminUser, body: { packageId: '00000000-0000-4000-8000-000000000000', billing: VALID_BILLING } } as any, r2);
    expect(r2.statusCode).toBe(404);
  });

  it('confirmar: 200 com o saldo; de novo: 409 PURCHASE_NOT_PENDING; vencida: 409 PURCHASE_EXPIRED', async () => {
    const { s, c } = controller();
    const p = s.repo.seed();
    const r1 = res();
    await c.confirm({ user: adminUser, params: { id: p.id } } as any, r1);
    expect(r1.statusCode).toBe(200);
    expect(r1.body.balance).toBe(10);
    const r2 = res();
    await c.confirm({ user: adminUser, params: { id: p.id } } as any, r2);
    expect([r2.statusCode, r2.body.code]).toEqual([409, 'PURCHASE_NOT_PENDING']);

    const vencida = s.repo.seed({ expiresAt: new Date('2026-12-15T11:00:00.000Z') });
    const r3 = res();
    await c.cancel({ user: adminUser, params: { id: vencida.id } } as any, r3);
    expect([r3.statusCode, r3.body.code]).toEqual([409, 'PURCHASE_EXPIRED']);
  });

  it('membro que não comprou e não é administrador: 404; id malformado: 404', async () => {
    const { s, c } = controller();
    const p = s.repo.seed();
    const r1 = res();
    await c.show({ user: recorderUser, params: { id: p.id } } as any, r1);
    expect(r1.statusCode).toBe(404);
    const r2 = res();
    await c.show({ user: adminUser, params: { id: 'abc' } } as any, r2);
    expect(r2.statusCode).toBe(404);
  });

  it('erro inesperado: 500 genérico, sem o corpo do pedido no log', async () => {
    const { s, c } = controller();
    s.repo.create = async () => {
      throw new Error('falha no banco');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = res();
    await c.create({ user: adminUser, body: { packageId: BASIC.id, billing: VALID_BILLING } } as any, r);
    expect(r.statusCode).toBe(500);
    expect(r.body.error).toBe('Não foi possível criar a compra.');
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/529\.?982|98765|Adhemar/);
    spy.mockRestore();
  });
});
