import { isValidCpf, normalizeCpf } from '../../../shared/domain/cpf';
import { BillingValidationError } from './PurchaseErrors';

/**
 * REQ 05 (Apêndice A, "dados da compra"): faturamento informado pelo comprador.
 * Objeto de valor: só existe já validado e normalizado (CPF, CEP e telefone só com dígitos,
 * UF em maiúsculas). Dado pessoal (LGPD): nunca vai para os logs (P5).
 */
export interface BillingDetails {
  fullName: string;
  email: string;
  /** DDD + número, 10 ou 11 dígitos */
  phone: string;
  /** 11 dígitos */
  cpf: string;
  /** 8 dígitos */
  cep: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  /** UF, 2 letras */
  state: string;
}

export const BILLING_LIMITS = {
  fullName: { min: 3, max: 120 },
  email: { max: 254 },
  street: { max: 120 },
  number: { max: 10 },
  complement: { max: 60 },
  district: { max: 60 },
  city: { max: 60 },
} as const;

export const BRAZILIAN_STATES: readonly string[] = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Texto obrigatório, sem espaços nas pontas e com espaços internos colapsados. */
function requiredText(input: Record<string, unknown>, field: string, label: string, max: number, min = 1): string {
  const raw = input[field];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new BillingValidationError(field, `Informe ${label}.`);
  }
  const value = raw.trim().replace(/\s+/g, ' ');
  if (value.length < min) throw new BillingValidationError(field, `${capitalize(label)} deve ter pelo menos ${min} caracteres.`);
  if (value.length > max) throw new BillingValidationError(field, `${capitalize(label)} deve ter no máximo ${max} caracteres.`);
  return value;
}

function capitalize(label: string): string {
  // "o nome completo" -> "O nome completo"
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Campo com máscara (CPF, CEP, telefone): aceita pontuação comum, mas nada de letras. */
function maskedDigits(input: Record<string, unknown>, field: string, label: string): string {
  const raw = input[field];
  if (typeof raw !== 'string' || raw.trim().length === 0) throw new BillingValidationError(field, `Informe ${label}.`);
  if (raw.length > 30 || !/^[\d\s().\-+/]+$/.test(raw)) {
    throw new BillingValidationError(field, `${capitalize(label)} deve ter só números.`);
  }
  return raw.replace(/\D/g, '');
}

/**
 * Valida e normaliza o faturamento. Primeiro erro encontrado: BillingValidationError com o campo
 * e a mensagem (400 na API). Campos extras são ignorados aqui (a rota recusa no schema).
 */
export function parseBillingDetails(input: unknown): BillingDetails {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new BillingValidationError('billing', 'Informe os dados de faturamento.');
  }
  const data = input as Record<string, unknown>;

  const fullName = requiredText(data, 'fullName', 'o nome completo', BILLING_LIMITS.fullName.max, BILLING_LIMITS.fullName.min);

  const email = requiredText(data, 'email', 'o e-mail', BILLING_LIMITS.email.max).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new BillingValidationError('email', 'Informe um e-mail válido.');

  const phone = maskedDigits(data, 'phone', 'o telefone');
  if (!/^[1-9]{2}\d{8,9}$/.test(phone)) {
    throw new BillingValidationError('phone', 'Informe o telefone com DDD (10 ou 11 dígitos).');
  }

  const cpfRaw = data.cpf;
  if (typeof cpfRaw !== 'string' || cpfRaw.trim().length === 0) throw new BillingValidationError('cpf', 'Informe o CPF.');
  if (cpfRaw.length > 20 || !/^[\d\s.\-]+$/.test(cpfRaw) || !isValidCpf(cpfRaw)) {
    throw new BillingValidationError('cpf', 'CPF inválido.');
  }
  const cpf = normalizeCpf(cpfRaw);

  const cep = maskedDigits(data, 'cep', 'o CEP');
  if (!/^\d{8}$/.test(cep)) throw new BillingValidationError('cep', 'O CEP deve ter 8 dígitos.');

  const street = requiredText(data, 'street', 'o endereço', BILLING_LIMITS.street.max);
  const number = requiredText(data, 'number', 'o número', BILLING_LIMITS.number.max);

  let complement: string | null = null;
  if (data.complement !== undefined && data.complement !== null) {
    if (typeof data.complement !== 'string') throw new BillingValidationError('complement', 'O complemento deve ser um texto.');
    const value = data.complement.trim().replace(/\s+/g, ' ');
    if (value.length > BILLING_LIMITS.complement.max) {
      throw new BillingValidationError('complement', `O complemento deve ter no máximo ${BILLING_LIMITS.complement.max} caracteres.`);
    }
    complement = value.length > 0 ? value : null;
  }

  const district = requiredText(data, 'district', 'o bairro', BILLING_LIMITS.district.max);
  const city = requiredText(data, 'city', 'a cidade', BILLING_LIMITS.city.max);

  const stateRaw = data.state;
  if (typeof stateRaw !== 'string' || stateRaw.trim().length === 0) throw new BillingValidationError('state', 'Informe o estado (UF).');
  const state = stateRaw.trim().toUpperCase();
  if (!BRAZILIAN_STATES.includes(state)) throw new BillingValidationError('state', 'Estado (UF) inválido.');

  return { fullName, email, phone, cpf, cep, street, number, complement, district, city, state };
}
