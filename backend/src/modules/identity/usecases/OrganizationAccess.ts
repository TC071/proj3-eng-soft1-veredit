import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { Organization, OrganizationRole } from '../domain/Organization';
import { NotOrganizationAdminError, OrganizationNotFoundError } from '../domain/OrganizationErrors';
import { can } from '../domain/Permissions';

export interface OrganizationAccessResult {
  organization: Organization;
  role: OrganizationRole;
}

/**
 * E-02 (D66): quem pode o quê numa organização, conferido no banco a cada pedido.
 * O papel lido agora vale na hora: um membro rebaixado ou removido perde o acesso no
 * próximo pedido, sem esperar o token vencer.
 */
export class OrganizationAccess {
  constructor(private readonly organizationRepository: IOrganizationRepository) {}

  /** Não-membro recebe o mesmo erro de organização inexistente (404): não revela que ela existe. */
  public async requireMember(organizationId: string, userId: string): Promise<OrganizationAccessResult> {
    const role = await this.organizationRepository.findMembershipRole(organizationId, userId);
    const organization = role ? await this.organizationRepository.findById(organizationId) : null;
    if (!role || !organization) throw new OrganizationNotFoundError();
    return { organization, role };
  }

  /**
   * Membro sem a permissão de gerenciar membros (só o administrador, matriz do E-04) recebe 403.
   * A organização vem da URL, não da sessão: por isso não usa o middleware `authorize` (D78).
   */
  public async requireAdmin(organizationId: string, userId: string): Promise<OrganizationAccessResult> {
    const access = await this.requireMember(organizationId, userId);
    if (!can(access.role, 'members:manage')) throw new NotOrganizationAdminError();
    return access;
  }
}
