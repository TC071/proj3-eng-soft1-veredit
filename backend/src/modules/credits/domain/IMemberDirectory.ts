/**
 * Nomes de usuários para o extrato (autor de cada lançamento).
 * ADR 4: o módulo de créditos não lê o esquema `identidade`; quem responde é o módulo de
 * identidade, por um adaptador ligado no app.ts.
 */
export interface IMemberDirectory {
  /** Nome de cada id; ids sem usuário (conta apagada) ficam fora do mapa. */
  findNames(userIds: string[]): Promise<Map<string, string>>;
}
