/**
 * Consulta de dados de usuários feita pelo módulo de registros (Apêndice A, REQ 13:
 * "usuário responsável pelo registro").
 * - D (Dependency Inversion): o caso de uso depende desta abstração, não do módulo de identidade.
 * - ADR 4: o módulo de registros não lê o schema `identidade` direto; quem responde é o
 *   próprio módulo de identidade, por meio de um adaptador ligado no app.ts.
 */
export interface UserProfileSummary {
  name: string;
  cpf: string;
  oab?: string;
}

export interface IUserDirectory {
  /** Nome do usuário, ou null se ele não existir mais. */
  findUserName(userId: string): Promise<string | null>;
  /** Perfil resumido para relatórios (Apêndice A, REQ 14: nome, CPF e OAB). */
  findUserProfile?(userId: string): Promise<UserProfileSummary | null>;
}
