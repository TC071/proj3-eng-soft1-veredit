import { apiRequest, ApiError } from './api';

/**
 * R4 (REQ 05 e 06): compra de créditos simulada com PIX. Só a lógica (D104: testável no Node, sem
 * jsdom): chamadas à API, máscaras e validação do faturamento, valores em reais e o estado da tela
 * de pagamento. As telas (BuyCreditsPage, PurchasePage) só mostram.
 */

export interface CreditPackage {
  id: string;
  code: string;
  name: string;
  credits: number;
  pricePerCreditCents: number;
  totalCents: number;
  benefits: string;
}

export type PurchaseStatus = 'PENDING' | 'APPROVED' | 'CANCELLED' | 'EXPIRED';

export interface PaymentInstructions {
  method: 'PIX';
  pixCopyPaste: string;
  qrCodeDataUrl: string;
  receiverName: string;
}

export interface Purchase {
  id: string;
  number: string;
  status: PurchaseStatus;
  packageId: string;
  packageName: string;
  credits: number;
  pricePerCreditCents: number;
  totalCents: number;
  paymentMethod: 'PIX';
  confirmationMethod: 'SELF_DECLARED' | null;
  buyerId: string;
  expiresAt: string;
  createdAt: string;
  resolvedAt: string | null;
  payment: PaymentInstructions | null;
}

/** Faturamento como o formulário guarda (com máscara); o backend normaliza e confere de novo. */
export interface BillingForm {
  fullName: string;
  email: string;
  phone: string;
  cpf: string;
  cep: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export const EMPTY_BILLING: BillingForm = {
  fullName: '',
  email: '',
  phone: '',
  cpf: '',
  cep: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
};

/** P7: nome e e-mail vêm da conta (editáveis); o resto começa vazio. */
export function initialBilling(user: { name: string; email: string } | null): BillingForm {
  return { ...EMPTY_BILLING, fullName: user?.name ?? '', email: user?.email ?? '' };
}

// ---------------------------------------------------------------
// Valores e máscaras
// ---------------------------------------------------------------

/** Centavos em reais (ex.: 22500 -> "R$ 225,00"). */
export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100).replace(/\s/g, ' ');
}

const digits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

/** 000.000.000-00 enquanto digita. */
export function maskCpf(value: string): string {
  const d = digits(value, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/** 00000-000 enquanto digita. */
export function maskCep(value: string): string {
  const d = digits(value, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** (00) 0000-0000 ou (00) 00000-0000 enquanto digita. */
export function maskPhone(value: string): string {
  const d = digits(value, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const split = rest.length === 9 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}

/** Mesma regra do backend (shared/domain/cpf.ts): dígitos verificadores, sem repetidos. */
export function isValidCpf(cpf: string): boolean {
  const d = cpf.replace(/\D/g, '');
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(d[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}

export const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

/**
 * Validação antes do envio (para o erro aparecer ao lado do campo). Os limites são os do backend,
 * que confere tudo de novo. Devolve { campo: mensagem }; vazio = válido.
 */
export function validateBilling(form: BillingForm): Partial<Record<keyof BillingForm, string>> {
  const errors: Partial<Record<keyof BillingForm, string>> = {};
  const text = (field: keyof BillingForm, label: string, max: number, min = 1) => {
    const v = form[field].trim();
    if (!v) errors[field] = `Informe ${label}.`;
    else if (v.length < min) errors[field] = `Mínimo de ${min} caracteres.`;
    else if (v.length > max) errors[field] = `Máximo de ${max} caracteres.`;
  };
  text('fullName', 'o nome completo', 120, 3);
  text('email', 'o e-mail', 254);
  if (!errors.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Informe um e-mail válido.';
  if (!/^[1-9]{2}\d{8,9}$/.test(form.phone.replace(/\D/g, ''))) errors.phone = 'Informe o telefone com DDD.';
  if (!isValidCpf(form.cpf)) errors.cpf = form.cpf.trim() ? 'CPF inválido.' : 'Informe o CPF.';
  if (form.cep.replace(/\D/g, '').length !== 8) errors.cep = 'O CEP deve ter 8 dígitos.';
  text('street', 'o endereço', 120);
  text('number', 'o número', 10);
  if (form.complement.trim().length > 60) errors.complement = 'Máximo de 60 caracteres.';
  text('district', 'o bairro', 60);
  text('city', 'a cidade', 60);
  if (!(BRAZILIAN_STATES as readonly string[]).includes(form.state.trim().toUpperCase())) errors.state = 'Escolha o estado.';
  return errors;
}

/** O que vai no corpo do POST (o complemento vazio vai como null). */
export function billingPayload(form: BillingForm) {
  return {
    fullName: form.fullName.trim(),
    email: form.email.trim(),
    phone: form.phone,
    cpf: form.cpf,
    cep: form.cep,
    street: form.street.trim(),
    number: form.number.trim(),
    complement: form.complement.trim() || null,
    district: form.district.trim(),
    city: form.city.trim(),
    state: form.state.trim().toUpperCase(),
  };
}

// ---------------------------------------------------------------
// Estado da tela de pagamento (Telas 10 e 11)
// ---------------------------------------------------------------

/** Segundos até a validade (0 se já passou). */
export function remainingSeconds(expiresAt: string, now: Date): number {
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000));
}

/** mm:ss (ou h:mm:ss acima de uma hora). */
export function formatRemaining(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * O que a tela mostra agora. A validade é conferida também no relógio do navegador: a compra
 * pendente vencida já aparece como expirada, sem os botões (o backend recusa de qualquer jeito).
 */
export type PurchaseScreen = 'awaiting-payment' | 'approved' | 'cancelled' | 'expired';

export function purchaseScreen(purchase: Pick<Purchase, 'status' | 'expiresAt'>, now: Date): PurchaseScreen {
  if (purchase.status === 'APPROVED') return 'approved';
  if (purchase.status === 'CANCELLED') return 'cancelled';
  if (purchase.status === 'EXPIRED' || remainingSeconds(purchase.expiresAt, now) === 0) return 'expired';
  return 'awaiting-payment';
}

/** Os botões "Já paguei" e "Cancelar" só valem aguardando pagamento e sem pedido em andamento. */
export function canResolve(screen: PurchaseScreen, busy: boolean): boolean {
  return screen === 'awaiting-payment' && !busy;
}

// ---------------------------------------------------------------
// API
// ---------------------------------------------------------------

export async function listPackages(): Promise<CreditPackage[]> {
  const data = await apiRequest('/credits/packages');
  return data.packages ?? [];
}

export async function createPurchase(packageId: string, billing: BillingForm): Promise<Purchase> {
  const data = await apiRequest('/credits/purchases', {
    method: 'POST',
    body: JSON.stringify({ packageId, billing: billingPayload(billing) }),
  });
  return data.purchase;
}

export async function getPurchase(purchaseId: string): Promise<Purchase> {
  const data = await apiRequest(`/credits/purchases/${encodeURIComponent(purchaseId)}`);
  return data.purchase;
}

export async function confirmPurchase(purchaseId: string): Promise<{ purchase: Purchase; balance: number }> {
  const data = await apiRequest(`/credits/purchases/${encodeURIComponent(purchaseId)}/confirm`, { method: 'POST' });
  return { purchase: data.purchase, balance: data.balance };
}

export async function cancelPurchase(purchaseId: string): Promise<Purchase> {
  const data = await apiRequest(`/credits/purchases/${encodeURIComponent(purchaseId)}/cancel`, { method: 'POST' });
  return data.purchase;
}

/** 409: a compra mudou de estado em outro lugar (outra aba, outro administrador) ou venceu; vale reler. */
export function isStalePurchaseError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409;
}

/** Erro de um campo do faturamento devolvido pelo backend ("billing.cpf" -> "cpf"). */
export function billingFieldErrors(err: unknown): Partial<Record<keyof BillingForm, string>> {
  const fields = (err as { fields?: Record<string, string> } | null)?.fields;
  if (!fields) return {};
  const result: Partial<Record<keyof BillingForm, string>> = {};
  for (const [key, message] of Object.entries(fields)) {
    const field = key.replace(/^billing\./, '') as keyof BillingForm;
    if (field in EMPTY_BILLING) result[field] = message;
  }
  return result;
}

/** Coluna "Referência" do extrato: o registro da captura ou a compra (R4). */
export function describeLedgerReference(entry: { recordId: string | null; purchaseId?: string | null }): string {
  if (entry.recordId) return `Registro nº ${entry.recordId.substring(0, 8)}`;
  if (entry.purchaseId) return `Compra nº ${entry.purchaseId.substring(0, 8)}`;
  return '—';
}
