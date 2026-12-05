/**
 * Consulta de dados de usuários feita pelo módulo de registros (Apêndice A, REQ 13:
 * "usuário responsável pelo registro").
 * - D (Dependency Inversion): o caso de uso depende desta abstração, não do módulo de identidade.
 * - ADR 4: o módulo de registros não lê o schema `identidade` direto; quem responde é o
 *   próprio módulo de identidade, por meio de um adaptador ligado no app.ts.
 */
export interface IUserDirectory {
  /** Nome do usuário, ou null se ele não existir mais. */
  findUserName(userId: string): Promise<string | null>;
  /** Organização pessoal do usuário, dona dos registros que ele cria (D65), ou null se não houver. */
  findPersonalOrganizationId(userId: string): Promise<string | null>;
}
