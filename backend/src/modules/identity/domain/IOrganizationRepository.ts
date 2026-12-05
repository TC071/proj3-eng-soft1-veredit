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

  /** @throws AlreadyMemberError */
  addMember(organizationId: string, userId: string, role: OrganizationRole): Promise<void>;

  /** @throws LastAdminError */
  changeRole(organizationId: string, userId: string, role: OrganizationRole): Promise<void>;

  /** @throws LastAdminError */
  removeMember(organizationId: string, userId: string): Promise<void>;

  countAdmins(organizationId: string): Promise<number>;
}
