import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { OrganizationSummary } from '../domain/Organization';

/** E-02: organizações de que o usuário é membro, com o papel dele em cada uma. */
export class ListMyOrganizationsUseCase {
  constructor(private readonly organizationRepository: IOrganizationRepository) {}

  public async execute(userId: string): Promise<OrganizationSummary[]> {
    return this.organizationRepository.listForUser(userId);
  }
}
