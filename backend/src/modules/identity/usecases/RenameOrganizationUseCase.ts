import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { IOrganizationRenamer } from '../domain/IOrganizationRenamer';
import { OrganizationSummary } from '../domain/Organization';
import { OrganizationManageForbiddenError, PersonalOrganizationRenameError } from '../domain/OrganizationErrors';
import { can } from '../domain/Permissions';
import { OrganizationAccess } from './OrganizationAccess';

export interface RenameOrganizationDTO {
  organizationId: string;
  /** Quem está renomeando (do token). */
  userId: string;
  /** Já validado e sem espaços nas pontas (renameOrganizationSchema). */
  name: string;
}

/**
 * D107: o administrador muda o nome da organização.
 *
 * - Princípio S: só renomear; a resposta tem o formato de GET /organizations.
 * - Princípio O: caso de uso irmão dos de membros, sem editar nenhum deles.
 * - Princípio D: depende só das interfaces do domínio (leitura e IOrganizationRenamer).
 *
 * Ordem das recusas: não-membro 404 (D66), sem `organizations:manage` 403, pessoal 400.
 * O mesmo nome responde sem gravar.
 */
export class RenameOrganizationUseCase {
  private readonly access: OrganizationAccess;

  constructor(
    private readonly organizationRepository: IOrganizationRepository,
    private readonly organizationRenamer: IOrganizationRenamer
  ) {
    this.access = new OrganizationAccess(organizationRepository);
  }

  public async execute(dto: RenameOrganizationDTO): Promise<OrganizationSummary> {
    const { organization, role } = await this.access.requireMember(dto.organizationId, dto.userId);
    if (!can(role, 'organizations:manage')) throw new OrganizationManageForbiddenError();
    if (organization.personal) throw new PersonalOrganizationRenameError();

    if (organization.name !== dto.name) {
      await this.organizationRenamer.rename(organization.id, dto.name, dto.userId);
    }

    return {
      id: organization.id,
      name: dto.name,
      personal: false,
      role,
      memberCount: await this.organizationRepository.countMembers(organization.id),
    };
  }
}
