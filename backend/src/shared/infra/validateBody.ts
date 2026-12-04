import { RequestHandler } from 'express';
import { z, ZodError, ZodErrorMap, ZodIssueCode, ZodTypeAny } from 'zod';

/**
 * C-03: validação das entradas da API com zod (ADR 3).
 *
 * Resposta de erro (400):
 *   { "error": "Informe o nome. Informe um e-mail válido.", "fields": { "name": "Informe o nome.", ... } }
 * - `error` junta todas as mensagens, para o frontend exibir direto (ele já mostra `data.error`);
 * - `fields` traz a primeira mensagem de cada campo, para uso futuro ao lado de cada input.
 */
export interface ValidationErrorBody {
  error: string;
  fields: Record<string, string>;
}

/**
 * Mensagens em português para o que os esquemas não definem explicitamente
 * (ex.: corpo que não é objeto, campo extra não permitido).
 * É registrado como mapa global do zod porque o global tem a menor precedência: as mensagens
 * definidas nos esquemas (required_error, invalid_type_error, errorMap do enum) continuam valendo.
 * Um mapa passado no safeParse teria precedência maior e as substituiria.
 */
const ptBRErrorMap: ZodErrorMap = (issue, ctx) => {
  const field = issue.path.join('.');
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.path.length === 0) return { message: 'O corpo da requisição deve ser um objeto JSON.' };
      if (issue.received === 'undefined') return { message: `O campo "${field}" é obrigatório.` };
      return { message: `O campo "${field}" tem um tipo inválido.` };
    case ZodIssueCode.unrecognized_keys:
      return { message: `Campo(s) não permitido(s): ${issue.keys.join(', ')}.` };
    default:
      return { message: field ? `O campo "${field}" é inválido.` : ctx.defaultError };
  }
};

z.setErrorMap(ptBRErrorMap);

export function formatValidationError(error: ZodError): ValidationErrorBody {
  const fields: Record<string, string> = {};
  const messages: string[] = [];
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    if (key && !fields[key]) fields[key] = issue.message;
    if (!messages.includes(issue.message)) messages.push(issue.message);
  }
  return { error: messages.join(' '), fields };
}

/** Middleware de rota: valida req.body com o esquema e troca o corpo pelos dados já normalizados. */
export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      res.status(400).json(formatValidationError(result.error));
      return;
    }
    req.body = result.data;
    next();
  };
}
