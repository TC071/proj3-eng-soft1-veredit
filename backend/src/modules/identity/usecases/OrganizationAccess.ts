import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { Organization, OrganizationRole } from '../domain/Organization';
import { NotOrganizationAdminError, OrganizationNotFoundError } from '../domain/OrganizationErrors';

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

  /** Membro que não é administrador recebe 403. */
  public async requireAdmin(organizationId: string, userId: string): Promise<OrganizationAccessResult> {
    const access = await this.requireMember(organizationId, userId);
    if (access.role !== 'ADMIN') throw new NotOrganizationAdminError();
    return access;
  }
}
