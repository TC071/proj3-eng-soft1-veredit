import { IWalletRepository } from '../domain/IWalletRepository';

/** E-06 (D85): saldo da carteira da organização ativa. Todos os membros veem. */
export class GetBalanceUseCase {
  constructor(private readonly walletRepository: IWalletRepository) {}

  public async execute(organizationId: string): Promise<{ organizationId: string; balance: number }> {
    return { organizationId, balance: await this.walletRepository.getBalance(organizationId) };
  }
}
