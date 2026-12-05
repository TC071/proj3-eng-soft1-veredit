import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { ITokenRevocationList } from '../domain/ITokenRevocationList';
import { IUserRepository } from '../domain/IUserRepository';
import { OrganizationNotFoundError, SessionEndedError } from '../domain/OrganizationErrors';
import { VerifiedToken } from '../domain/TokenPayload';
import { IssuedSession, SessionIssuer } from './SessionIssuer';

/**
 * E-03 (D73): troca a organização ativa. O token do pedido é CONSUMIDO (vai para a lista de
 * bloqueio) antes de o novo ser emitido, de forma atômica: entre pedidos simultâneos com o
 * mesmo token, ou com um logout ao mesmo tempo, no máximo um consegue trocar. O novo token
 * herda a expiração e a versão de sessões do antigo: trocar não estende nem renova a sessão.
 */
export class SwitchOrganizationUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly organizationRepository: IOrganizationRepository,
    private readonly revocationList: ITokenRevocationList,
    private readonly sessionIssuer: SessionIssuer
  ) {}

  public async execute(current: VerifiedToken, organizationId: string): Promise<IssuedSession> {
    // Não-membro recebe o mesmo 404 de organização inexistente (D66), sem consumir o token
    const role = await this.organizationRepository.findMembershipRole(organizationId, current.userId);
    if (!role) throw new OrganizationNotFoundError();

    // Senha trocada depois da conferência do middleware: a sessão acabou (D57)
    const user = await this.userRepository.findById(current.userId);
    if (!user || user.sessionVersion !== current.sessionVersion) throw new SessionEndedError();

    // Só quem consumir o token segue. Se a emissão falhar depois disso, a pessoa entra de novo
    if (!(await this.revocationList.revoke(current.jti, current.userId, current.expiresAt))) {
      throw new SessionEndedError();
    }
    return this.sessionIssuer.issue(user, organizationId, current);
  }
}
