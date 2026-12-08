import { IOrganizationRepository } from '../../identity/domain/IOrganizationRepository';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import { IOrganizationDirectory } from '../domain/IOrganizationDirectory';

/**
 * E-08 (ADR 4, DIP): adaptador que responde ao módulo de registros consultando o módulo de identidade.
 */
export class IdentityOrganizationDirectory implements IOrganizationDirectory {
  constructor(
    private readonly organizationRepository: IOrganizationRepository,
    private readonly userRepository: IUserRepository
  ) {}

  public async isPersonalOrganization(organizationId: string): Promise<boolean> {
    const org = await this.organizationRepository.findById(organizationId);
    return Boolean(org?.personal);
  }

  public async isOrganizationMember(organizationId: string, userId: string): Promise<boolean> {
    const role = await this.organizationRepository.findMembershipRole(organizationId, userId);
    return role !== null;
  }

  public async findUserNames(userIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const users = await this.userRepository.findByIds(unique);
    return new Map(users.map((u) => [u.id, u.name]));
  }
}
