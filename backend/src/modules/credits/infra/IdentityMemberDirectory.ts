import { IMemberDirectory } from '../domain/IMemberDirectory';
import { IUserRepository } from '../../identity/domain/IUserRepository';

/**
 * Adaptador (ADR 4): o módulo de créditos pergunta os nomes ao módulo de identidade, sem ler
 * o esquema `identidade`. Se os serviços forem separados, só este adaptador muda.
 */
export class IdentityMemberDirectory implements IMemberDirectory {
  constructor(private readonly userRepository: IUserRepository) {}

  public async findNames(userIds: string[]): Promise<Map<string, string>> {
    // Uma consulta só para a página inteira do extrato
    const users = await this.userRepository.findByIds(userIds);
    return new Map(users.map((u) => [u.id, u.name]));
  }
}
