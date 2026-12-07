import { IMemberDirectory } from '../domain/IMemberDirectory';
import { IUserRepository } from '../../identity/domain/IUserRepository';

/**
 * Adaptador (ADR 4): o módulo de créditos pergunta os nomes ao módulo de identidade, sem ler
 * o esquema `identidade`. Se os serviços forem separados, só este adaptador muda.
 */
export class IdentityMemberDirectory implements IMemberDirectory {
  constructor(private readonly userRepository: IUserRepository) {}

  public async findNames(userIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const id of userIds) {
      const user = await this.userRepository.findById(id);
      if (user) names.set(id, user.name);
    }
    return names;
  }
}
