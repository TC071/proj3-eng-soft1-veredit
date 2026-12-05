import { IUserDirectory } from '../domain/IUserDirectory';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import { IOrganizationRepository } from '../../identity/domain/IOrganizationRepository';

/**
 * Adaptador: responde ao módulo de registros usando o repositório do módulo de identidade.
 * Se os serviços forem separados, só este adaptador muda (por exemplo, para uma chamada HTTP).
 */
export class IdentityUserDirectory implements IUserDirectory {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly organizationRepository: IOrganizationRepository
  ) {}

  public async findUserName(userId: string): Promise<string | null> {
    const user = await this.userRepository.findById(userId);
    return user ? user.name : null;
  }

  public async findPersonalOrganizationId(userId: string): Promise<string | null> {
    return this.organizationRepository.findPersonalOrganizationId(userId);
  }
}
