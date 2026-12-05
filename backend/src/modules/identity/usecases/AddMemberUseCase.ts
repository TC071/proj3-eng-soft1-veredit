import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { IUserRepository } from '../domain/IUserRepository';
import { OrganizationMember, OrganizationRole } from '../domain/Organization';
import {
  AccountNotFoundError,
  AlreadyMemberError,
  MemberNotFoundError,
  PersonalOrganizationError,
} from '../domain/OrganizationErrors';
import { OrganizationAccess } from './OrganizationAccess';

export interface AddMemberDTO {
  organizationId: string;
  /** Quem está adicionando (do token). */
  userId: string;
  email: string;
  role: OrganizationRole;
}

/**
 * E-02 (D67): o administrador adiciona uma conta já cadastrada, pelo e-mail.
 * Sem convite por e-mail nesta sprint.
 */
export class AddMemberUseCase {
  private readonly access: OrganizationAccess;

  constructor(
    private readonly organizationRepository: IOrganizationRepository,
    private readonly userRepository: IUserRepository
  ) {
    this.access = new OrganizationAccess(organizationRepository);
  }

  public async execute(dto: AddMemberDTO): Promise<OrganizationMember> {
    const { organization } = await this.access.requireAdmin(dto.organizationId, dto.userId);
    if (organization.personal) throw new PersonalOrganizationError();

    const account = await this.userRepository.findByEmailIgnoringCase(dto.email);
    if (!account) throw new AccountNotFoundError();

    if (await this.organizationRepository.findMembershipRole(organization.id, account.id)) {
      throw new AlreadyMemberError();
    }
    await this.organizationRepository.addMember(organization.id, account.id, dto.role, dto.userId);

    const member = await this.organizationRepository.findMember(organization.id, account.id);
    if (!member) throw new MemberNotFoundError(); // removido logo em seguida por outro pedido
    return member;
  }
}
