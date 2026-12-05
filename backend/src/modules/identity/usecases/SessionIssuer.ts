import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { ITokenGenerator } from '../domain/ITokenGenerator';
import { VerifiedToken } from '../domain/TokenPayload';
import { OrganizationRole, OrganizationSummary } from '../domain/Organization';
import { User } from '../domain/User';

/** Organização ativa na resposta da sessão. role null = a pessoa não é mais membro (D72). */
export interface ActiveOrganization {
  id: string;
  name: string;
  personal: boolean;
  role: OrganizationRole | null;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  accountType: string;
}

/** Resposta do login e da troca de organização (E-03, D73). */
export interface IssuedSession {
  token: string;
  user: SessionUser;
  activeOrganization: ActiveOrganization;
  organizations: OrganizationSummary[];
}

export function toSessionUser(user: User): SessionUser {
  return { id: user.id, name: user.name, email: user.email, accountType: user.accountType };
}

/**
 * E-03: emite o token com a organização ativa e monta a resposta comum ao login e à troca.
 * O chamador já conferiu que o usuário é membro de `organization`.
 */
export class SessionIssuer {
  constructor(
    private readonly organizationRepository: IOrganizationRepository,
    private readonly tokenGenerator: ITokenGenerator
  ) {}

  /**
   * @param continuing Na troca de organização (D73), o token que está sendo substituído: o novo
   * mantém a versão de sessões que acabou de ser conferida (uma troca de senha no meio do pedido
   * não gera um token válido na versão nova, D57) e a expiração dele (trocar não estende a sessão).
   */
  public async issue(
    user: User,
    organizationId: string,
    continuing?: Pick<VerifiedToken, 'sessionVersion' | 'expiresAt'>
  ): Promise<IssuedSession> {
    const organizations = await this.organizationRepository.listForUser(user.id);
    const active = organizations.find((o) => o.id === organizationId);
    if (!active) throw new Error(`Organização ${organizationId} fora das organizações do usuário ${user.id}.`);

    const token = this.tokenGenerator.generateToken(
      {
        userId: user.id,
        email: user.email,
        accountType: user.accountType,
        sessionVersion: continuing ? continuing.sessionVersion : user.sessionVersion,
        organizationId,
      },
      continuing ? { expiresAt: continuing.expiresAt } : {}
    );
    return {
      token,
      user: toSessionUser(user),
      activeOrganization: { id: active.id, name: active.name, personal: active.personal, role: active.role },
      organizations,
    };
  }
}
