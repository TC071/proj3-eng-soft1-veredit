import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  billingFieldErrors,
  billingPayload,
  canResolve,
  confirmPurchase,
  createPurchase,
  describeLedgerReference,
  formatBRL,
  formatRemaining,
  initialBilling,
  isStalePurchaseError,
  isValidCpf,
  listPackages,
  maskCep,
  maskCpf,
  maskPhone,
  purchaseScreen,
  remainingSeconds,
  validateBilling,
  type BillingForm,
} from '../src/services/purchases';
import { ApiError } from '../src/services/api';

/** D104: dublês de fetch, localStorage e window (o service roda no Node, sem navegador). */
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: () => 'token-de-teste' });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

const VALID: BillingForm = {
  fullName: 'Ana Souza',
  email: 'ana@exemplo.com',
  phone: '(71) 98765-4321',
  cpf: '529.982.247-25',
  cep: '40170-110',
  street: 'Av. Adhemar de Barros',
  number: '100',
  complement: '  ',
  district: 'Ondina',
  city: 'Salvador',
  state: 'ba',
};

describe('valores e máscaras', () => {
  it('formata centavos em reais', () => {
    expect(formatBRL(5000)).toBe('R$ 50,00');
    expect(formatBRL(22500)).toBe('R$ 225,00');
    expect(formatBRL(450)).toBe('R$ 4,50');
  });

  it('máscara de CPF, CEP e telefone enquanto digita, ignorando letras e excesso', () => {
    expect(maskCpf('52998')).toBe('529.98');
    expect(maskCpf('52998224725999')).toBe('529.982.247-25');
    expect(maskCep('40170a110')).toBe('40170-110');
    expect(maskPhone('7')).toBe('(7');
    expect(maskPhone('7198765')).toBe('(71) 9876-5');
    expect(maskPhone('7132345678')).toBe('(71) 3234-5678');
    expect(maskPhone('71987654321')).toBe('(71) 98765-4321');
  });

  it('CPF com dígitos verificadores, igual ao backend', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
  });
});

describe('faturamento (Apêndice A, P7)', () => {
  it('nome e e-mail vêm da conta', () => {
    expect(initialBilling({ name: 'Ana', email: 'ana@x.com' })).toMatchObject({ fullName: 'Ana', email: 'ana@x.com', cpf: '' });
  });

  it('formulário válido não tem erros, e o corpo vai normalizado', () => {
    expect(validateBilling(VALID)).toEqual({});
    expect(billingPayload(VALID)).toMatchObject({ complement: null, state: 'BA' });
  });

  it('aponta cada campo inválido', () => {
    const errors = validateBilling({ ...VALID, cpf: '123', cep: '401', phone: '1234', state: 'XX', email: 'x', fullName: 'A', city: '' });
    expect(Object.keys(errors).sort()).toEqual(['cep', 'city', 'cpf', 'email', 'fullName', 'phone', 'state']);
  });

  it('erros por campo devolvidos pelo backend ("billing.cpf")', () => {
    expect(billingFieldErrors(new ApiError('CPF inválido.', 400, undefined, { 'billing.cpf': 'CPF inválido.' }))).toEqual({ cpf: 'CPF inválido.' });
    expect(billingFieldErrors(new Error('rede'))).toEqual({});
  });
});

describe('estado da tela de pagamento (Telas 10 e 11)', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');
  const pending = { status: 'PENDING' as const, expiresAt: '2026-12-15T12:30:00.000Z' };

  it('aguardando pagamento, com a contagem regressiva', () => {
    expect(purchaseScreen(pending, now)).toBe('awaiting-payment');
    expect(remainingSeconds(pending.expiresAt, now)).toBe(1800);
    expect(formatRemaining(1800)).toBe('30:00');
    expect(formatRemaining(65)).toBe('01:05');
    expect(formatRemaining(3725)).toBe('1:02:05');
  });

  it('venceu no relógio do navegador: expirada, sem botões', () => {
    const later = new Date('2026-12-15T12:30:00.000Z');
    expect(purchaseScreen(pending, later)).toBe('expired');
    expect(remainingSeconds(pending.expiresAt, later)).toBe(0);
    expect(canResolve(purchaseScreen(pending, later), false)).toBe(false);
  });

  it('aprovada, cancelada e expirada no servidor', () => {
    expect(purchaseScreen({ ...pending, status: 'APPROVED' }, now)).toBe('approved');
    expect(purchaseScreen({ ...pending, status: 'CANCELLED' }, now)).toBe('cancelled');
    expect(purchaseScreen({ ...pending, status: 'EXPIRED' }, now)).toBe('expired');
  });

  it('botões desligados enquanto um pedido está em andamento (duplo clique)', () => {
    expect(canResolve('awaiting-payment', false)).toBe(true);
    expect(canResolve('awaiting-payment', true)).toBe(false);
    expect(canResolve('approved', false)).toBe(false);
  });

  it('referência do extrato: registro ou compra', () => {
    expect(describeLedgerReference({ recordId: 'abcdef1234', purchaseId: null })).toBe('Registro nº abcdef12');
    expect(describeLedgerReference({ recordId: null, purchaseId: '9b0000001234' })).toBe('Compra nº 9b000000');
    expect(describeLedgerReference({ recordId: null })).toBe('—');
  });
});

describe('API de compras', () => {
  it('lista os pacotes', async () => {
    respond(200, { packages: [{ id: 'p1', code: 'BASIC' }] });
    expect(await listPackages()).toEqual([{ id: 'p1', code: 'BASIC' }]);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/credits/packages');
  });

  it('cria a compra com o pacote e o faturamento normalizado, com o token', async () => {
    respond(201, { purchase: { id: 'c1', status: 'PENDING' } });
    const purchase = await createPurchase('p1', VALID);
    expect(purchase).toEqual({ id: 'c1', status: 'PENDING' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:8000/api/credits/purchases');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer token-de-teste');
    expect(JSON.parse(init.body)).toEqual({ packageId: 'p1', billing: billingPayload(VALID) });
  });

  it('400 do backend vira ApiError com os campos', async () => {
    respond(400, { error: 'CPF inválido.', fields: { 'billing.cpf': 'CPF inválido.' } });
    const err = await createPurchase('p1', VALID).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(billingFieldErrors(err)).toEqual({ cpf: 'CPF inválido.' });
  });

  it('confirmar devolve a compra e o saldo; 409 é "estado mudou, releia"', async () => {
    respond(200, { purchase: { id: 'c1', status: 'APPROVED' }, balance: 13 });
    expect(await confirmPurchase('c1')).toEqual({ purchase: { id: 'c1', status: 'APPROVED' }, balance: 13 });
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/credits/purchases/c1/confirm');

    respond(409, { error: 'Esta compra já foi confirmada.', code: 'PURCHASE_NOT_PENDING' });
    const err = await confirmPurchase('c1').catch((e) => e);
    expect(isStalePurchaseError(err)).toBe(true);
    expect(err.message).toBe('Esta compra já foi confirmada.');
  });
});
