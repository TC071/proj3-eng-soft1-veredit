/**
 * Dados carregados no JWT (ADR 2 e ADR 5).
 */
export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}
