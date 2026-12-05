/**
 * Leitura das organizações (E-01). As rotas de organizações e membros vêm no E-02.
 */
export interface IOrganizationRepository {
  /** Organização pessoal do usuário (criada no cadastro), ou null se ele não existir. */
  findPersonalOrganizationId(userId: string): Promise<string | null>;
}
