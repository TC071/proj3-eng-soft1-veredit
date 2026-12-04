/** Token de redefinição recém-gerado: o valor vai no link do e-mail; só o hash vai para o banco. */
export interface GeneratedResetToken {
  token: string;
  tokenHash: string;
}

/**
 * C04 (REQ 02): geração dos tokens de redefinição de senha.
 * Princípio D: os casos de uso não conhecem o algoritmo (crypto do Node, hoje).
 */
export interface IResetTokenService {
  /** Gera um token imprevisível (S2) e o hash dele (S3). */
  generate(): GeneratedResetToken;
  /** Hash de um token recebido, para procurá-lo no banco. Sempre o mesmo para o mesmo token. */
  hash(token: string): string;
}
