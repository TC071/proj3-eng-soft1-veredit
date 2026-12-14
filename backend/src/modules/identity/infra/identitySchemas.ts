import { z } from 'zod';
import { isValidCpf, normalizeCpf } from '../domain/Cpf';

/**
 * C-03: esquemas de entrada do módulo de identidade (REQ 01 e REQ 03).
 * Os limites seguem as colunas de identidade.users, para que nenhum valor chegue ao banco
 * e volte como erro do Postgres.
 */

const CPF_PATTERN = /^(\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/;
const OAB_PATTERN = /^\d{1,6}\/[A-Z]{2}$/;
const PASSWORD_MIN_LENGTH = 8;
/**
 * O bcrypt só considera os primeiros 72 bytes da senha (D43). O limite é em bytes UTF-8,
 * não em caracteres: "ç", "ã" e "é" ocupam 2 bytes e um emoji, 4. Com o limite em
 * caracteres, uma senha acentuada longa teria o final ignorado sem aviso.
 */
const PASSWORD_MAX_BYTES = 72;

/**
 * Regra da senha, a mesma no cadastro (REQ 01) e na redefinição (REQ 02, S11).
 * Contas antigas com senha curta passam a seguir a regra quando redefinem a senha.
 */
export const passwordSchema = z
  .string({ required_error: 'Informe a senha.', invalid_type_error: 'A senha deve ser um texto.' })
  .min(PASSWORD_MIN_LENGTH, `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`)
  .refine(
    (password) => Buffer.byteLength(password, 'utf8') <= PASSWORD_MAX_BYTES,
    `A senha é longa demais: use no máximo ${PASSWORD_MAX_BYTES} caracteres sem acento (letras acentuadas e emojis contam como mais de um).`
  );

/** E-mail no cadastro (REQ 01) e no pedido de redefinição (REQ 02). */
const emailSchema = z
  .string({ required_error: 'Informe o e-mail.', invalid_type_error: 'O e-mail deve ser um texto.' })
  .trim()
  .min(1, 'Informe o e-mail.')
  .max(255, 'O e-mail deve ter no máximo 255 caracteres.')
  .email('Informe um e-mail válido.');

export const registerSchema = z
  .object({
    name: z
      .string({ required_error: 'Informe o nome.', invalid_type_error: 'O nome deve ser um texto.' })
      .trim()
      .min(1, 'Informe o nome.')
      .max(255, 'O nome deve ter no máximo 255 caracteres.'),
    email: emailSchema,
    password: passwordSchema,
    accountType: z.enum(['lawyer', 'common'], {
      errorMap: () => ({ message: 'Informe o tipo de conta: "common" (usuário comum) ou "lawyer" (advogado).' }),
    }),
    // D62: aceita com ou sem pontuação e guarda só os dígitos
    cpf: z
      .string({ required_error: 'Informe o CPF.', invalid_type_error: 'O CPF deve ser um texto.' })
      .trim()
      .regex(CPF_PATTERN, 'Informe um CPF com 11 dígitos, com ou sem pontuação (ex.: 000.000.000-00).')
      .transform(normalizeCpf)
      .refine(isValidCpf, 'CPF inválido: confira os dígitos.'),
    // D62: número da OAB e UF, como "123456/BA" (o banco confere o mesmo formato)
    oab: z
      .string({ invalid_type_error: 'O número da OAB deve ser um texto.' })
      .trim()
      .toUpperCase()
      .nullish()
      .transform((value) => value || undefined)
      .refine((value) => value === undefined || OAB_PATTERN.test(value), 'Informe a OAB com o número e a UF, como 123456/BA.'),
  })
  .superRefine((data, ctx) => {
    if (data.accountType === 'lawyer' && !data.oab) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['oab'],
        message: 'Número de OAB é obrigatório para cadastro de advogado.',
      });
    }
  });

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Informe o e-mail.', invalid_type_error: 'O e-mail deve ser um texto.' })
    .trim()
    .min(1, 'Informe o e-mail.'),
  password: z
    .string({ required_error: 'Informe a senha.', invalid_type_error: 'A senha deve ser um texto.' })
    .min(1, 'Informe a senha.'),
});

/** REQ 02: pedido do link de redefinição. */
export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

/**
 * REQ 02: nova senha a partir do link. O token não tem o formato conferido aqui: um token
 * malformado recebe a mesma resposta de um inexistente ("Link inválido ou expirado").
 */
export const resetPasswordSchema = z.object({
  token: z
    .string({ required_error: 'O link de redefinição está incompleto.', invalid_type_error: 'O link de redefinição está incompleto.' })
    .trim()
    .min(1, 'O link de redefinição está incompleto.')
    .max(200, 'O link de redefinição é inválido.'),
  password: passwordSchema,
});

// ---------------------------------------------------------------
// E-02: organizações e membros
// ---------------------------------------------------------------

const organizationRoleSchema = z.enum(['ADMIN', 'RECORDER', 'VIEWER'], {
  errorMap: () => ({ message: 'Informe o papel: "ADMIN" (administrador), "RECORDER" (registrador) ou "VIEWER" (consulta).' }),
});

/** Nome da organização: o mesmo na criação e na renomeação (D107). */
const organizationNameSchema = z
  .string({ required_error: 'Informe o nome da organização.', invalid_type_error: 'O nome deve ser um texto.' })
  .trim()
  .min(1, 'Informe o nome da organização.')
  .max(255, 'O nome da organização deve ter no máximo 255 caracteres.');

export const createOrganizationSchema = z
  .object({
    name: organizationNameSchema,
  })
  .strict();

/** D107: renomear a organização. */
export const renameOrganizationSchema = z
  .object({
    name: organizationNameSchema,
  })
  .strict();

/** D67: o papel padrão de quem entra é registrador. */
export const addMemberSchema = z
  .object({
    email: emailSchema,
    role: organizationRoleSchema.default('RECORDER'),
  })
  .strict();

export const changeMemberRoleSchema = z
  .object({
    role: organizationRoleSchema,
  })
  .strict();

/** E-03 (D73): trocar a organização ativa. */
export const switchOrganizationSchema = z
  .object({
    organizationId: z.string({
      required_error: 'Informe a organização.',
      invalid_type_error: 'A organização deve ser um texto.',
    }),
  })
  .strict();
