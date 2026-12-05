import { v4 as uuidv4 } from 'uuid';
import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { OrganizationSummary } from '../domain/Organization';

export interface CreateOrganizationDTO {
  userId: string;
  /** Já validado e sem espaços nas pontas (createOrganizationSchema). */
  name: string;
}

/** E-02 (N1): qualquer usuário cria uma organização e vira o administrador dela. */
export class CreateOrganizationUseCase {
  constructor(private readonly organizationRepository: IOrganizationRepository) {}

  public async execute(dto: CreateOrganizationDTO): Promise<OrganizationSummary> {
    const id = uuidv4();
    await this.organizationRepository.createWithAdmin({ id, name: dto.name, personal: false, createdBy: dto.userId });
    return { id, name: dto.name, personal: false, role: 'ADMIN', memberCount: 1 };
  }
}
