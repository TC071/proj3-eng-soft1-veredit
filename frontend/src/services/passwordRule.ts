/**
 * Regra da senha, a mesma do backend (identitySchemas.ts): cadastro (REQ 01) e redefinição (REQ 02, S11).
 * O bcrypt só considera os primeiros 72 bytes, então o limite é em bytes UTF-8 (D43):
 * letras acentuadas ocupam 2 bytes e emojis, 4.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

/** Mensagem do problema da senha, ou null se ela segue a regra. */
export function passwordRuleError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return `A senha é longa demais: use no máximo ${PASSWORD_MAX_BYTES} caracteres sem acento (letras acentuadas e emojis contam como mais de um).`;
  }
  return null;
}
