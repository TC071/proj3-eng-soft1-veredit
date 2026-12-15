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
  // REQ 08 e REQ 09: captura de tela (SCREENSHOT) ou gravação de vídeo de navegação (VIDEO)
  captureType: z
    .enum(['SCREENSHOT', 'VIDEO'], {
      errorMap: () => ({ message: 'Tipo de captura inválido: use "SCREENSHOT" ou "VIDEO".' }),
    })
    .optional(),
  // D116: alta (o servidor coleta) ou baixa (o navegador do usuário coleta)
  integrityLevel: z
    .enum(['HIGH', 'LOW'], {
      errorMap: () => ({ message: 'Nível de integridade inválido: use "HIGH" ou "LOW".' }),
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

/**
 * D98: campos de texto do multipart do upload de vídeo (chegam como string).
 * Só confere o formato; a faixa da duração (até 120 000 ms) e a janela da data da gravação (D99)
 * são regras do caso de uso. A data precisa ser ISO 8601 completo, com `Z` ou deslocamento
 * (`2026-12-08T12:00:00.000Z`, `2026-12-08T09:00:00-03:00`): textos como "2026" ou "Dec 1 1990",
 * que `new Date()` aceitaria, são recusados.
 */
export const uploadVideoMetadataSchema = z.object({
  declaredDurationMs: z.coerce
    .number({ invalid_type_error: 'A duração da gravação deve ser um número em milissegundos.' })
    .finite('A duração da gravação deve ser um número em milissegundos.'),
  recordedAtUtc: z
    .string({ required_error: 'Informe a data e hora da gravação.', invalid_type_error: 'A data da gravação deve ser um texto.' })
    .datetime({ offset: true, message: 'Informe a data e hora da gravação em formato ISO 8601 (ex.: 2026-12-08T12:00:00.000Z).' })
    .transform((value) => new Date(value)),
});

/**
 * D118: campo de texto do envio da captura de tela em baixa integridade. A data precisa ser ISO 8601
 * completo (mesma regra do vídeo); a janela possível é regra do caso de uso.
 */
export const uploadScreenshotMetadataSchema = z.object({
  capturedAtUtc: z
    .string({ required_error: 'Informe a data e hora da captura.', invalid_type_error: 'A data da captura deve ser um texto.' })
    .datetime({ offset: true, message: 'Informe a data e hora da captura em formato ISO 8601 (ex.: 2026-12-08T12:00:00.000Z).' })
    .transform((value) => new Date(value)),
});
