import { z } from 'zod';
import { INTERNAL_REFERENCE_MAX_LENGTH, TITLE_MAX_LENGTH } from '../domain/RecordAnnotations';

/**
 * C-03: esquemas de entrada do módulo de registros (REQ 08 e C-13).
 * As regras de título e referência usam os mesmos limites do domínio (RecordAnnotations),
 * que continua validando nos casos de uso.
 */

const TARGET_URL_MAX_LENGTH = 2048;

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const titleSchema = z
  .string({ required_error: 'Informe o título do registro.', invalid_type_error: 'O título deve ser um texto.' })
  .trim()
  .min(1, 'Informe o título do registro.')
  .max(TITLE_MAX_LENGTH, `O título deve ter no máximo ${TITLE_MAX_LENGTH} caracteres.`);

/** Opcional; texto vazio ou null significam "sem referência". */
const internalReferenceSchema = z
  .string({ invalid_type_error: 'A referência interna deve ser um texto.' })
  .trim()
  .max(INTERNAL_REFERENCE_MAX_LENGTH, `A referência interna deve ter no máximo ${INTERNAL_REFERENCE_MAX_LENGTH} caracteres.`)
  .nullable();

export const createRecordSchema = z.object({
  targetUrl: z
    .string({ required_error: 'Informe o endereço da página.', invalid_type_error: 'O endereço da página deve ser um texto.' })
    .trim()
    .min(1, 'Informe o endereço da página.')
    .max(TARGET_URL_MAX_LENGTH, `O endereço da página deve ter no máximo ${TARGET_URL_MAX_LENGTH} caracteres.`)
    .refine(isHttpUrl, 'Informe um endereço válido, começando com http:// ou https://.'),
  title: titleSchema,
  internalReference: internalReferenceSchema.optional(),
  // Só a captura de tela existe hoje; VIDEO entra quando houver a VideoCaptureStrategy
  captureType: z
    .enum(['SCREENSHOT'], {
      errorMap: () => ({ message: 'Tipo de captura inválido: no momento só existe a captura de tela ("SCREENSHOT").' }),
    })
    .optional(),
});

/** C-13: só título e referência podem ser alterados; qualquer outro campo é recusado. */
export const updateRecordAnnotationsSchema = z
  .object({
    title: titleSchema.optional(),
    internalReference: internalReferenceSchema.optional(),
  })
  .strict()
  .refine((data) => data.title !== undefined || data.internalReference !== undefined, {
    message: 'Informe o título ou a referência interna a alterar.',
  });

/** E-08 (N2, ADR 11): compartilhar com um membro específico (UUID) ou com toda a organização (null). */
export const shareRecordSchema = z
  .object({
    sharedWithUserId: z
      .string({ invalid_type_error: 'O identificador do membro deve ser um texto.' })
      .uuid('Informe um identificador válido de membro ou null para toda a organização.')
      .nullable(),
  })
  .strict();

/** E-08 (D83): filtro da listagem de registros (todos, meus ou compartilhados comigo). */
export const listRecordsQuerySchema = z
  .object({
    scope: z.enum(['all', 'mine', 'shared'], {
      errorMap: () => ({ message: 'Filtro inválido: use "all", "mine" ou "shared".' }),
    }).optional(),
  })
  .strict();
