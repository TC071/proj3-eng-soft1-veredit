import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import {
  LastAdminError,
  MemberNotFoundError,
  NotOrganizationAdminError,
  PersonalOrganizationError,
} from '../domain/OrganizationErrors';
import { OrganizationAccess } from './OrganizationAccess';
import { can } from '../domain/Permissions';

export interface RemoveMemberDTO {
  organizationId: string;
  /** Quem está removendo (do token). Igual a memberId = sair da organização. */
  userId: string;
  memberId: string;
}

export type OnMemberRemovedHook = (organizationId: string, userId: string) => Promise<void>;

/**
 * E-02 (D69): o administrador remove um membro, ou o próprio membro sai, com qualquer papel.
 * O último administrador só sai se for também o último membro: a organização fica vazia,
 * e ninguém fica preso numa organização em que foi posto sem querer (D67 não pede aceite).
 * Os registros de quem sai ficam na organização (D65, D70), e os compartilhamentos individuais
 * recebidos por ele são revogados pelo gancho `onMemberRemoved` (E-08, D81).
 */
export class RemoveMemberUseCase {
  private readonly access: OrganizationAccess;

  constructor(
    private readonly organizationRepository: IOrganizationRepository,
    private readonly onMemberRemoved?: OnMemberRemovedHook
  ) {
    this.access = new OrganizationAccess(organizationRepository);
  }

  public async execute(dto: RemoveMemberDTO): Promise<void> {
    const leaving = dto.userId === dto.memberId;
    const { organization, role } = await this.access.requireMember(dto.organizationId, dto.userId);
    if (!leaving && !can(role, 'members:manage')) throw new NotOrganizationAdminError();
    if (organization.personal) throw new PersonalOrganizationError();

    const target = leaving ? role : await this.organizationRepository.findMembershipRole(organization.id, dto.memberId);
    if (!target) throw new MemberNotFoundError();

    if (
      target === 'ADMIN' &&
      (await this.organizationRepository.countAdmins(organization.id)) <= 1 &&
      (await this.organizationRepository.countMembers(organization.id)) > 1
    ) {
      throw new LastAdminError();
    }
    await this.organizationRepository.removeMember(organization.id, dto.memberId, leaving ? null : dto.userId);
    if (this.onMemberRemoved) {
      await this.onMemberRemoved(organization.id, dto.memberId);
    }
  }
}
