import { IEmailQueue } from '../../identity/domain/IEmailQueue';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import { IOrganizationRepository } from '../../identity/domain/IOrganizationRepository';
import { CreditGrantNotification, ICreditGrantNotifier } from '../domain/ICreditGrantNotifier';

/**
 * EM-02 (C05, ADR 8, SOLID — D): busca o destinatário e o nome da organização no módulo de
 * identidade e enfileira o e-mail `creditsGranted`. Usuário apagado: não enfileira e não falha.
 */
export class IdentityCreditGrantNotifier implements ICreditGrantNotifier {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly organizationRepository: Pick<IOrganizationRepository, 'findById'>,
    private readonly emailQueue: IEmailQueue,
    private readonly walletUrl: string
  ) {}

  public async notifyCreditsGranted(data: CreditGrantNotification): Promise<void> {
    const user = await this.userRepository.findById(data.userId);
    if (!user) return;
    const organization = await this.organizationRepository.findById(data.organizationId);
    const organizationName = !organization
      ? 'sua organização'
      : organization.personal
        ? 'sua organização pessoal'
        : organization.name;

    await this.emailQueue.enqueue({
      to: user.email,
      template: 'creditsGranted',
      data: {
        name: user.name,
        organizationName,
        amountCredits: data.amountCredits,
        newBalance: data.newBalance,
        reason: data.reason,
        grantedBy: user.name,
        grantedAt: data.grantedAt.toISOString(),
        walletUrl: this.walletUrl,
      },
    });
  }
}
