import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { OrganizationMember } from '../domain/Organization';
import { OrganizationAccess } from './OrganizationAccess';

export interface ListMembersDTO {
  organizationId: string;
  userId: string;
}

/** E-02 (D70): qualquer membro vê quem faz parte da organização (para saber com quem compartilhar). */
export class ListMembersUseCase {
  private readonly access: OrganizationAccess;

  constructor(private readonly organizationRepository: IOrganizationRepository) {
    this.access = new OrganizationAccess(organizationRepository);
  }

  public async execute(dto: ListMembersDTO): Promise<OrganizationMember[]> {
    await this.access.requireMember(dto.organizationId, dto.userId);
    return this.organizationRepository.listMembers(dto.organizationId);
  }
}
