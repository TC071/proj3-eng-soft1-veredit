import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { ITokenRevocationList } from '../domain/ITokenRevocationList';
import { IUserRepository } from '../domain/IUserRepository';
import { OrganizationNotFoundError } from '../domain/OrganizationErrors';
import { VerifiedToken } from '../domain/TokenPayload';
import { IssuedSession, SessionIssuer } from './SessionIssuer';

/**
 * E-03 (D73): troca a organização ativa. Emite um token novo e revoga o do pedido, para a
 * sessão não acumular tokens válidos de organizações diferentes.
 */
export class SwitchOrganizationUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly organizationRepository: IOrganizationRepository,
    private readonly revocationList: ITokenRevocationList,
    private readonly sessionIssuer: SessionIssuer
  ) {}

  public async execute(current: VerifiedToken, organizationId: string): Promise<IssuedSession> {
    // Não-membro recebe o mesmo 404 de organização inexistente (D66)
    const role = await this.organizationRepository.findMembershipRole(organizationId, current.userId);
    if (!role) throw new OrganizationNotFoundError();

    const user = await this.userRepository.findById(current.userId);
    if (!user) throw new Error('Sessão sem usuário.'); // o middleware acabou de conferir

    const session = await this.sessionIssuer.issue(user, organizationId);
    // Só depois de tudo pronto: se a revogação falhar, o pedido falha e o token antigo segue valendo
    await this.revocationList.revoke(current.jti, current.userId, current.expiresAt);
    return session;
  }
}
