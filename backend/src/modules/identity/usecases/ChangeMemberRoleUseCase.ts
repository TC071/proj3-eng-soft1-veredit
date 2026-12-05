import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { OrganizationMember, OrganizationRole } from '../domain/Organization';
import { LastAdminError, MemberNotFoundError, PersonalOrganizationError } from '../domain/OrganizationErrors';
import { OrganizationAccess } from './OrganizationAccess';

export interface ChangeMemberRoleDTO {
  organizationId: string;
  /** Quem está alterando (do token). */
  userId: string;
  memberId: string;
  role: OrganizationRole;
}

/** E-02 (D69): o administrador muda o papel de um membro; o último administrador não é rebaixado. */
export class ChangeMemberRoleUseCase {
  private readonly access: OrganizationAccess;

  constructor(private readonly organizationRepository: IOrganizationRepository) {
    this.access = new OrganizationAccess(organizationRepository);
  }

  public async execute(dto: ChangeMemberRoleDTO): Promise<OrganizationMember> {
    const { organization } = await this.access.requireAdmin(dto.organizationId, dto.userId);
    if (organization.personal) throw new PersonalOrganizationError();

    const current = await this.organizationRepository.findMembershipRole(organization.id, dto.memberId);
    if (!current) throw new MemberNotFoundError();

    if (current !== dto.role) {
      // Mensagem clara antes do banco; o repositório repete a conferência para pedidos simultâneos
      if (current === 'ADMIN' && (await this.organizationRepository.countAdmins(organization.id)) <= 1) {
        throw new LastAdminError();
      }
      await this.organizationRepository.changeRole(organization.id, dto.memberId, dto.role, dto.userId);
    }

    const member = await this.organizationRepository.findMember(organization.id, dto.memberId);
    if (!member) throw new MemberNotFoundError();
    return member;
  }
}
