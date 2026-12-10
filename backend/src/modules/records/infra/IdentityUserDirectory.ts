import { IUserDirectory, UserProfileSummary } from '../domain/IUserDirectory';
import { IUserRepository } from '../../identity/domain/IUserRepository';

/**
 * Adaptador: responde ao módulo de registros usando o repositório do módulo de identidade.
 * Se os serviços forem separados, só este adaptador muda (por exemplo, para uma chamada HTTP).
 */
export class IdentityUserDirectory implements IUserDirectory {
  constructor(
    private readonly userRepository: IUserRepository
  ) {}

  public async findUserName(userId: string): Promise<string | null> {
    const user = await this.userRepository.findById(userId);
    return user ? user.name : null;
  }

  public async findUserProfile(userId: string): Promise<UserProfileSummary | null> {
    const user = await this.userRepository.findById(userId);
    if (!user) return null;
    return { name: user.name, cpf: user.cpf, oab: user.oab };
  }
}
