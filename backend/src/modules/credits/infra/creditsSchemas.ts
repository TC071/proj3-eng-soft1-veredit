import { z } from 'zod';
import { MAX_GRANT_AMOUNT, NOTE_MAX_LENGTH, NOTE_MIN_LENGTH } from '../domain/LedgerEntry';
import { DEFAULT_STATEMENT_LIMIT, MAX_STATEMENT_LIMIT } from '../usecases/ListStatementUseCase';

/** E-06 (D89): concessão de créditos. */
export const grantCreditsSchema = z
  .object({
    amount: z
      .number({ required_error: 'Informe a quantidade de créditos.', invalid_type_error: 'A quantidade deve ser um número.' })
      .int('A quantidade deve ser um número inteiro.')
      .min(1, 'A quantidade deve ser de pelo menos 1 crédito.')
      .max(MAX_GRANT_AMOUNT, `A quantidade deve ser de no máximo ${MAX_GRANT_AMOUNT} créditos.`),
    note: z
      .string({ required_error: 'Informe o motivo da concessão.', invalid_type_error: 'O motivo deve ser um texto.' })
      .trim()
      .min(NOTE_MIN_LENGTH, `Informe o motivo da concessão (pelo menos ${NOTE_MIN_LENGTH} caracteres).`)
      .max(NOTE_MAX_LENGTH, `O motivo deve ter no máximo ${NOTE_MAX_LENGTH} caracteres.`),
  })
  .strict();

/** E-06 (D90): paginação do extrato pela query string. */
export const statementQuerySchema = z
  .object({
    limit: z.coerce
      .number({ invalid_type_error: 'O limite deve ser um número.' })
      .int('O limite deve ser um número inteiro.')
      .min(1, 'O limite deve ser de pelo menos 1.')
      .max(MAX_STATEMENT_LIMIT, `O limite deve ser de no máximo ${MAX_STATEMENT_LIMIT}.`)
      .default(DEFAULT_STATEMENT_LIMIT),
    before: z.string().uuid('O cursor "before" é inválido.').optional(),
  })
  .strict();

/**
 * R4 (REQ 05): pedido de compra. Aqui só a forma (textos, sem campos extras); o conteúdo de cada
 * campo do faturamento (CPF, CEP, UF...) é validado no domínio (parseBillingDetails), com a
 * mensagem do campo.
 */
const billingText = (label: string, max: number) =>
  z.string({ required_error: `Informe ${label}.`, invalid_type_error: `O campo ${label} deve ser um texto.` }).max(max, `O campo ${label} é longo demais.`);

export const createPurchaseSchema = z
  .object({
    packageId: z
      .string({ required_error: 'Escolha um pacote.', invalid_type_error: 'O pacote é inválido.' })
      .uuid('O pacote é inválido.'),
    billing: z
      .object(
        {
          fullName: billingText('o nome completo', 200),
          email: billingText('o e-mail', 300),
          phone: billingText('o telefone', 30),
          cpf: billingText('o CPF', 20),
          cep: billingText('o CEP', 30),
          street: billingText('o endereço', 200),
          number: billingText('o número', 30),
          complement: billingText('o complemento', 200).nullable().optional(),
          district: billingText('o bairro', 200),
          city: billingText('a cidade', 200),
          state: billingText('o estado', 10),
        },
        { required_error: 'Informe os dados de faturamento.', invalid_type_error: 'Os dados de faturamento são inválidos.' }
      )
      .strict(),
  })
  .strict();

/** Id de compra na URL. */
export const purchaseIdSchema = z.string().uuid();
