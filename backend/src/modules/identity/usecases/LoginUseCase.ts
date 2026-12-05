import { IUserRepository } from '../domain/IUserRepository';
import { IPasswordHasher } from '../domain/IPasswordHasher';
import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { MissingPersonalOrganizationError } from '../domain/OrganizationErrors';
import { InvalidCredentialsError } from '../domain/InvalidCredentialsError';
import { IssuedSession, SessionIssuer } from './SessionIssuer';

export interface LoginDTO {
  email: string;
  password: string;
}

/** E-03 (D73): token, usuário, organização ativa (a pessoal) e as organizações dele. */
export type LoginResult = IssuedSession;

/**
 * REQ 03: Logar no sistema (Autenticação com JWT)
 * Princípios SOLID:
 * - S (Single Responsibility): Foco exclusivo no fluxo de autenticação e credenciais.
 * - D (Dependency Inversion): Injeção de repositório, hasher e gerador de token.
 */
export class LoginUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordHasher: IPasswordHasher,
    private readonly organizationRepository: IOrganizationRepository,
    private readonly sessionIssuer: SessionIssuer
  ) {}

  public async execute(dto: LoginDTO): Promise<LoginResult> {
    const user = await this.userRepository.findByEmailIgnoringCase(dto.email);
    if (!user) {
      throw new InvalidCredentialsError();
    }

    const isPasswordValid = await this.passwordHasher.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new InvalidCredentialsError();
    }

    // E-03 (D73): o login entra sempre na organização pessoal; as outras, pela troca
    const personalOrganizationId = await this.organizationRepository.findPersonalOrganizationId(user.id);
    if (!personalOrganizationId) throw new MissingPersonalOrganizationError(user.id);

    return this.sessionIssuer.issue(user, personalOrganizationId);
  }
}

