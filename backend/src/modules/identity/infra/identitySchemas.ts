import { z } from 'zod';

/**
 * C-03: esquemas de entrada do módulo de identidade (REQ 01 e REQ 03).
 * Os limites seguem as colunas de identidade.users, para que nenhum valor chegue ao banco
 * e volte como erro do Postgres.
 */

const CPF_PATTERN = /^(\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/;
/** O bcrypt só considera os primeiros 72 bytes da senha. */
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72;

export const registerSchema = z
  .object({
    name: z
      .string({ required_error: 'Informe o nome.', invalid_type_error: 'O nome deve ser um texto.' })
      .trim()
      .min(1, 'Informe o nome.')
      .max(255, 'O nome deve ter no máximo 255 caracteres.'),
    email: z
      .string({ required_error: 'Informe o e-mail.', invalid_type_error: 'O e-mail deve ser um texto.' })
      .trim()
      .min(1, 'Informe o e-mail.')
      .max(255, 'O e-mail deve ter no máximo 255 caracteres.')
      .email('Informe um e-mail válido.'),
    password: z
      .string({ required_error: 'Informe a senha.', invalid_type_error: 'A senha deve ser um texto.' })
      .min(PASSWORD_MIN_LENGTH, `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`)
      .max(PASSWORD_MAX_LENGTH, `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`),
    role: z.enum(['lawyer', 'common'], {
      errorMap: () => ({ message: 'Informe o tipo de usuário: "common" (usuário comum) ou "lawyer" (advogado).' }),
    }),
    cpf: z
      .string({ required_error: 'Informe o CPF.', invalid_type_error: 'O CPF deve ser um texto.' })
      .trim()
      .regex(CPF_PATTERN, 'Informe um CPF com 11 dígitos, com ou sem pontuação (ex.: 000.000.000-00).'),
    oab: z
      .string({ invalid_type_error: 'O número da OAB deve ser um texto.' })
      .trim()
      .max(50, 'O número da OAB deve ter no máximo 50 caracteres.')
      .nullish()
      .transform((value) => value || undefined),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'lawyer' && !data.oab) {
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
