import { Organization, OrganizationMember, OrganizationRole, OrganizationSummary } from './Organization';

/**
 * Organizações e membros (E-01, E-02), no esquema identidade.
 *
 * As regras de integridade também valem no banco (D63). Os métodos que alteram membros
 * traduzem os erros do banco para os erros de domínio: AlreadyMemberError (membro repetido)
 * e LastAdminError (a organização ficaria sem administrador, inclusive numa corrida entre
 * dois pedidos simultâneos).
 */
export interface IOrganizationRepository {
  /** Organização pessoal do usuário (criada no cadastro), ou null se ele não existir. */
  findPersonalOrganizationId(userId: string): Promise<string | null>;

  /** Cria a organização com o usuário como ADMIN, numa transação. */
  createWithAdmin(organization: Organization): Promise<void>;

  findById(organizationId: string): Promise<Organization | null>;

  /** Papel do usuário na organização, ou null se ele não for membro. */
  findMembershipRole(organizationId: string, userId: string): Promise<OrganizationRole | null>;

  /** Organizações de que o usuário é membro: a pessoal primeiro, depois por nome. */
  listForUser(userId: string): Promise<OrganizationSummary[]>;

  /** Membros da organização: administradores primeiro, depois por nome. */
  listMembers(organizationId: string): Promise<OrganizationMember[]>;

  findMember(organizationId: string, userId: string): Promise<OrganizationMember | null>;

  /*
   * Alterações de membros. actingAdminId: quem pediu a alteração, conferido como ADMIN na
   * MESMA transação da alteração (D66), com a linha dele travada até o fim: um administrador
   * rebaixado ao mesmo tempo não consegue concluir a alteração. null = o próprio membro saindo.
   *
   * Todas podem lançar NotOrganizationAdminError, OrganizationNotFoundError (quem pediu não é
   * mais membro) e ConcurrentMembershipChangeError (impasse entre pedidos simultâneos).
   */

  /** @throws AlreadyMemberError */
  addMember(organizationId: string, userId: string, role: OrganizationRole, actingAdminId: string): Promise<void>;

  /** @throws LastAdminError */
  changeRole(organizationId: string, userId: string, role: OrganizationRole, actingAdminId: string): Promise<void>;

  /** @throws LastAdminError */
  removeMember(organizationId: string, userId: string, actingAdminId: string | null): Promise<void>;

  countAdmins(organizationId: string): Promise<number>;

  countMembers(organizationId: string): Promise<number>;
}
