import { RecordValidationError } from './RecordValidationError';

/**
 * Anotações do usuário sobre o registro: título (Apêndice A) e referência interna (D09).
 * Não fazem parte do conteúdo capturado nem do hash SHA-256 (ADR 7), por isso podem ser
 * definidas na criação e editadas depois da captura (C-13) sem afetar a prova.
 */
export const TITLE_MAX_LENGTH = 200;
export const INTERNAL_REFERENCE_MAX_LENGTH = 120;

/** Título obrigatório: sem espaços nas pontas, não vazio, até TITLE_MAX_LENGTH caracteres. */
export function normalizeTitle(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title) {
    throw new RecordValidationError('Informe o título do registro.');
  }
  if (title.length > TITLE_MAX_LENGTH) {
    throw new RecordValidationError(`O título deve ter no máximo ${TITLE_MAX_LENGTH} caracteres.`);
  }
  return title;
}

/** Referência opcional: texto vazio (ou ausente) vira "sem referência". */
export function normalizeInternalReference(value: unknown): string | undefined {
  const reference = typeof value === 'string' && value.trim() ? value.trim() : undefined;
  if (reference && reference.length > INTERNAL_REFERENCE_MAX_LENGTH) {
    throw new RecordValidationError(
      `A referência interna deve ter no máximo ${INTERNAL_REFERENCE_MAX_LENGTH} caracteres.`
    );
  }
  return reference;
}
