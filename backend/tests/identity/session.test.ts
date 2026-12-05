import { beforeEach, describe, expect, it } from 'vitest';
import { FakePasswordHasher, InMemoryOrganizationRepository, InMemoryRevocationList, InMemoryUserRepository, makeUser } from './fakes';
import { ITokenGenerator, TokenOptions } from '../../src/modules/identity/domain/ITokenGenerator';
import { AuthenticatedUser, TokenPayload, VerifiedToken } from '../../src/modules/identity/domain/TokenPayload';
import { SessionIssuer } from '../../src/modules/identity/usecases/SessionIssuer';
import { LoginUseCase } from '../../src/modules/identity/usecases/LoginUseCase';
import { SwitchOrganizationUseCase } from '../../src/modules/identity/usecases/SwitchOrganizationUseCase';
import { GetSessionUseCase } from '../../src/modules/identity/usecases/GetSessionUseCase';
import {
  MissingPersonalOrganizationError,
  OrganizationNotFoundError,
  SessionEndedError,
} from '../../src/modules/identity/domain/OrganizationErrors';
import { InvalidCredentialsError } from '../../src/modules/identity/domain/InvalidCredentialsError';

/** Gera "tokens" legíveis, para conferir o que foi emitido. */
class RecordingTokenGenerator implements ITokenGenerator {
  issued: TokenPayload[] = [];
  options: (TokenOptions | undefined)[] = [];
  generateToken(payload: TokenPayload, options?: TokenOptions) {
    this.issued.push(payload);
    this.options.push(options);
    return `token-${this.issued.length}`;
  }
}

/** E-03: organização ativa na sessão (D71 a D74). */
describe('sessão com organização ativa (E-03)', () => {
  let users: InMemoryUserRepository;
  let orgs: InMemoryOrganizationRepository;
  let tokens: RecordingTokenGenerator;
  let revocation: InMemoryRevocationList;
  let login: LoginUseCase;
  let switchOrganization: SwitchOrganizationUseCase;
  let getSession: GetSessionUseCase;

  const current: VerifiedToken = {
    userId: 'ana',
    email: 'ana@exemplo.com',
    accountType: 'common',
    sessionVersion: 0,
    organizationId: 'pessoal-ana',
    jti: 'jti-atual',
    expiresAt: new Date('2026-12-05T20:00:00Z'),
  };

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    users.users.push(
      makeUser({ id: 'ana', name: 'Ana', email: 'ana@exemplo.com', passwordHash: 'hashed:senha-segura' }),
      makeUser({ id: 'bia', name: 'Bia', email: 'bia@exemplo.com' })
    );
    orgs = new InMemoryOrganizationRepository(users);
    await orgs.createWithAdmin({ id: 'pessoal-ana', name: 'Ana', personal: true, createdBy: 'ana' });
    await orgs.createWithAdmin({ id: 'escritorio', name: 'Escritório', personal: false, createdBy: 'bia' });
    await orgs.addMember('escritorio', 'ana', 'RECORDER', 'bia');
    await orgs.createWithAdmin({ id: 'outra', name: 'Outra', personal: false, createdBy: 'bia' });

    tokens = new RecordingTokenGenerator();
    revocation = new InMemoryRevocationList(users, orgs);
    const issuer = new SessionIssuer(orgs, tokens);
    login = new LoginUseCase(users, new FakePasswordHasher(), orgs, issuer);
    switchOrganization = new SwitchOrganizationUseCase(users, orgs, revocation, issuer);
    getSession = new GetSessionUseCase(users, orgs);
  });

  describe('login (D73)', () => {
    it('entra na organização pessoal e devolve a lista de organizações com o papel em cada uma', async () => {
      const result = await login.execute({ email: 'ana@exemplo.com', password: 'senha-segura' });

      expect(result.token).toBe('token-1');
      expect(tokens.issued[0]).toMatchObject({ userId: 'ana', organizationId: 'pessoal-ana' });
      expect(result.activeOrganization).toEqual({ id: 'pessoal-ana', name: 'Ana', personal: true, role: 'ADMIN' });
      expect(result.organizations.map((o) => [o.id, o.role])).toEqual([
        ['pessoal-ana', 'ADMIN'],
        ['escritorio', 'RECORDER'],
      ]);
      expect(result.user).toEqual({ id: 'ana', name: 'Ana', email: 'ana@exemplo.com', accountType: 'common' });
    });

    it('senha errada ou e-mail sem conta: InvalidCredentialsError, sem token', async () => {
      await expect(login.execute({ email: 'ana@exemplo.com', password: 'errada' })).rejects.toBeInstanceOf(InvalidCredentialsError);
      await expect(login.execute({ email: 'ninguem@exemplo.com', password: 'senha-segura' })).rejects.toBeInstanceOf(
        InvalidCredentialsError
      );
      expect(tokens.issued).toHaveLength(0);
    });

    it('usuário sem organização pessoal é um erro interno, não "credenciais inválidas"', async () => {
      users.users.push(makeUser({ id: 'sem-org', email: 'sem@exemplo.com', passwordHash: 'hashed:senha-segura' }));
      await expect(login.execute({ email: 'sem@exemplo.com', password: 'senha-segura' })).rejects.toBeInstanceOf(
        MissingPersonalOrganizationError
      );
    });
  });

  describe('trocar de organização (D73)', () => {
    it('emite um token novo para a organização escolhida e revoga o antigo', async () => {
      const result = await switchOrganization.execute(current, 'escritorio');

      expect(tokens.issued.at(-1)).toMatchObject({ userId: 'ana', organizationId: 'escritorio' });
      expect(result.activeOrganization).toEqual({ id: 'escritorio', name: 'Escritório', personal: false, role: 'RECORDER' });
      expect(revocation.revoked.get('jti-atual')).toEqual({ userId: 'ana', expiresAt: current.expiresAt });
    });

    it('o token novo herda a expiração e a versão de sessões do antigo: trocar não estende a sessão', async () => {
      await switchOrganization.execute(current, 'escritorio');
      expect(tokens.options.at(-1)).toEqual({ expiresAt: current.expiresAt });
      expect(tokens.issued.at(-1)?.sessionVersion).toBe(current.sessionVersion);
    });

    it('o mesmo token não troca duas vezes: a segunda recebe "sessão encerrada", sem token novo', async () => {
      await switchOrganization.execute(current, 'escritorio');
      await expect(switchOrganization.execute(current, 'pessoal-ana')).rejects.toBeInstanceOf(SessionEndedError);
      expect(tokens.issued).toHaveLength(1);
    });

    it('depois do logout, o token não troca de organização', async () => {
      await revocation.revoke(current.jti, current.userId, current.expiresAt); // logout
      await expect(switchOrganization.execute(current, 'escritorio')).rejects.toBeInstanceOf(SessionEndedError);
      expect(tokens.issued).toHaveLength(0);
    });

    it('senha trocada no meio do pedido: sessão encerrada, sem token na versão nova (D57)', async () => {
      await users.updatePassword('ana', 'hashed:nova');
      await expect(switchOrganization.execute(current, 'escritorio')).rejects.toBeInstanceOf(SessionEndedError);
      expect(tokens.issued).toHaveLength(0);
    });

    it('organização de que não é membro, ou inexistente: 404, sem token novo e sem revogar o atual', async () => {
      for (const organizationId of ['outra', 'nao-existe']) {
        await expect(switchOrganization.execute(current, organizationId)).rejects.toBeInstanceOf(OrganizationNotFoundError);
      }
      expect(tokens.issued).toHaveLength(0);
      expect(revocation.revoked.size).toBe(0);
    });
  });

  describe('sessão atual (D74)', () => {
    const auth = (organizationRole: AuthenticatedUser['organizationRole']): AuthenticatedUser => ({
      ...current,
      organizationId: 'escritorio',
      organizationRole,
    });

    it('mostra a organização ativa com o papel atual e a lista de organizações', async () => {
      const session = await getSession.execute(auth('VIEWER'));
      expect(session.activeOrganization).toEqual({ id: 'escritorio', name: 'Escritório', personal: false, role: 'VIEWER' });
      expect(session.organizations).toHaveLength(2);
    });

    it('quem saiu da organização ativa vê o papel nulo, e ela some da lista (D72)', async () => {
      await orgs.removeMember('escritorio', 'ana', null);
      const session = await getSession.execute(auth(null));
      expect(session.activeOrganization).toMatchObject({ id: 'escritorio', role: null });
      expect(session.organizations.map((o) => o.id)).toEqual(['pessoal-ana']);
    });
  });
});
