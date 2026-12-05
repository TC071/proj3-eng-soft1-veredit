import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { IUserRepository } from '../domain/IUserRepository';
import { OrganizationSummary } from '../domain/Organization';
import { AuthenticatedUser } from '../domain/TokenPayload';
import { ActiveOrganization, SessionUser, toSessionUser } from './SessionIssuer';

export interface CurrentSession {
  user: SessionUser;
  /** role é o papel ATUAL (lido do banco neste pedido); null se a pessoa saiu ou foi removida (D72). */
  activeOrganization: ActiveOrganization;
  organizations: OrganizationSummary[];
}

/**
 * E-03 (D74): a sessão atual, para o frontend se atualizar depois de uma mudança de papel
 * ou de uma remoção, sem novo login.
 */
export class GetSessionUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly organizationRepository: IOrganizationRepository
  ) {}

  public async execute(auth: AuthenticatedUser): Promise<CurrentSession> {
    const [user, organizations, organization] = await Promise.all([
      this.userRepository.findById(auth.userId),
      this.organizationRepository.listForUser(auth.userId),
      this.organizationRepository.findById(auth.organizationId),
    ]);
    // O middleware acabou de conferir o usuário e a organização (D57, D63): sumir agora é inesperado
    if (!user || !organization) throw new Error('Sessão sem usuário ou sem organização.');

    return {
      user: toSessionUser(user),
      activeOrganization: {
        id: organization.id,
        name: organization.name,
        personal: organization.personal,
        role: auth.organizationRole,
      },
      organizations,
    };
  }
}
