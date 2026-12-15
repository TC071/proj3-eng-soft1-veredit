import { EmailMessage } from '../../src/modules/identity/domain/EmailMessage';
import { IEmailQueue } from '../../src/modules/identity/domain/IEmailQueue';
import { IPasswordHasher } from '../../src/modules/identity/domain/IPasswordHasher';
import {
  IPasswordResetTokenRepository,
  NewPasswordResetToken,
} from '../../src/modules/identity/domain/IPasswordResetTokenRepository';
import { ITokenRevocationList, SessionCheck } from '../../src/modules/identity/domain/ITokenRevocationList';
import { VerifiedToken } from '../../src/modules/identity/domain/TokenPayload';
import { IUserRepository } from '../../src/modules/identity/domain/IUserRepository';
import { User } from '../../src/modules/identity/domain/User';
import {
  Organization,
  OrganizationMember,
  OrganizationRole,
  OrganizationSummary,
} from '../../src/modules/identity/domain/Organization';
import { IOrganizationRepository } from '../../src/modules/identity/domain/IOrganizationRepository';
import { IOrganizationRenamer } from '../../src/modules/identity/domain/IOrganizationRenamer';
import {
  AlreadyMemberError,
  LastAdminError,
  NotOrganizationAdminError,
  OrganizationNotFoundError,
  PersonalOrganizationRenameError,
} from '../../src/modules/identity/domain/OrganizationErrors';

/** Usuários em memória. */
export class InMemoryUserRepository implements IUserRepository {
  users: User[] = [];

  async findByCpf(cpf: string) { return this.users.find((u) => u.cpf === cpf) ?? null; }
  async findById(id: string) { return this.users.find((u) => u.id === id) ?? null; }
  async findByIds(ids: string[]) { return this.users.filter((u) => ids.includes(u.id)); }
  organizations: Organization[] = [];
  async saveWithPersonalOrganization(user: User, organization: Organization) {
    this.users.push(user);
    this.organizations.push(organization);
  }
  async findByEmailIgnoringCase(email: string) {
    const matches = this.users.filter((u) => u.email.toLowerCase() === email.toLowerCase());
    return matches.find((u) => u.email === email) ?? matches[0] ?? null;
  }
  async updatePassword(userId: string, passwordHash: string) {
    const index = this.users.findIndex((u) => u.id === userId);
    const current = this.users[index];
    this.users[index] = new User({ ...current, passwordHash, sessionVersion: current.sessionVersion + 1 });
  }
}

interface StoredToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: number;
  usedAt: number | null;
  createdAt: number;
  requestedIp?: string;
}

/** Tokens em memória, com um relógio controlado pelo teste. */
export class InMemoryResetTokenRepository implements IPasswordResetTokenRepository {
  tokens: StoredToken[] = [];
  nowMs = Date.parse('2026-12-04T15:00:00Z');

  advanceMinutes(minutes: number) { this.nowMs += minutes * 60_000; }

  async issue(token: NewPasswordResetToken, maxPerHour: number) {
    const recent = this.tokens.filter((t) => t.userId === token.userId && t.createdAt > this.nowMs - 60 * 60_000);
    if (recent.length >= maxPerHour) return false;
    await this.invalidateAllForUser(token.userId);
    this.tokens.push({
      id: token.id,
      userId: token.userId,
      tokenHash: token.tokenHash,
      expiresAt: this.nowMs + token.ttlMinutes * 60_000,
      usedAt: null,
      createdAt: this.nowMs,
      requestedIp: token.requestedIp,
    });
    return true;
  }

  async consume(tokenHash: string) {
    const token = this.tokens.find((t) => t.tokenHash === tokenHash && t.usedAt === null && t.expiresAt > this.nowMs);
    if (!token) return null;
    token.usedAt = this.nowMs;
    return token.userId;
  }

  async invalidateAllForUser(userId: string) {
    this.tokens.filter((t) => t.userId === userId && t.usedAt === null).forEach((t) => (t.usedAt = this.nowMs));
  }
}

export class FakeEmailQueue implements IEmailQueue {
  messages: EmailMessage[] = [];
  async enqueue(message: EmailMessage) { this.messages.push(message); }
}

/** "Hash" legível nos testes: hash(x) = "hashed:x". */
export class FakePasswordHasher implements IPasswordHasher {
  async hash(plainText: string) { return `hashed:${plainText}`; }
  async compare(plainText: string, hashed: string) { return hashed === `hashed:${plainText}`; }
}

export function makeUser(overrides: Partial<ConstructorParameters<typeof User>[0]> = {}): User {
  return new User({
    id: 'user-1',
    name: 'Maria Souza',
    email: 'Maria@Exemplo.com.br',
    passwordHash: 'hashed:senha-antiga',
    accountType: 'common',
    cpf: '52998224725',
    ...overrides,
  });
}

/**
 * Lista de bloqueio em memória: tokens revogados pelo jti e versão das sessões (D57),
 * lida do repositório de usuários, como faz o Postgres. O papel na organização ativa (D71)
 * vem do repositório de organizações; sem ele, o papel é sempre ADMIN.
 */
export class InMemoryRevocationList implements ITokenRevocationList {
  revoked = new Map<string, { userId: string; expiresAt: Date }>();
  failing = false;
  constructor(
    private readonly users?: InMemoryUserRepository,
    private readonly organizations?: IOrganizationRepository
  ) {}
  async revoke(jti: string, userId: string, expiresAt: Date) {
    if (this.revoked.has(jti)) return false;
    this.revoked.set(jti, { userId, expiresAt });
    return true;
  }
  async checkSession(token: Pick<VerifiedToken, 'jti' | 'userId' | 'sessionVersion' | 'organizationId'>): Promise<SessionCheck> {
    if (this.failing) throw new Error('banco fora do ar');
    const organizationRole = this.organizations
      ? await this.organizations.findMembershipRole(token.organizationId, token.userId)
      : 'ADMIN';
    if (this.revoked.has(token.jti)) return { revoked: true, organizationRole };
    if (!this.users) return { revoked: false, organizationRole };
    const user = await this.users.findById(token.userId);
    return { revoked: !user || user.sessionVersion !== token.sessionVersion, organizationRole };
  }
}

/**
 * Organizações em memória (E-02). Repete as regras do banco que os casos de uso não conferem
 * sozinhos: membro repetido (AlreadyMemberError) e organização sem administrador (LastAdminError).
 */
/** Também renomeia (IOrganizationRenamer, D107); renameCalls conta as gravações. */
export class InMemoryOrganizationRepository implements IOrganizationRepository, IOrganizationRenamer {
  organizations: Organization[] = [];
  memberships: { organizationId: string; userId: string; role: OrganizationRole; since: Date }[] = [];
  renameCalls = 0;

  constructor(private readonly users: InMemoryUserRepository) {}

  async findPersonalOrganizationId(userId: string) {
    return this.organizations.find((o) => o.personal && o.createdBy === userId)?.id ?? null;
  }
  async createWithAdmin(organization: Organization) {
    this.organizations.push(organization);
    this.memberships.push({ organizationId: organization.id, userId: organization.createdBy, role: 'ADMIN', since: new Date() });
  }
  async findById(id: string) { return this.organizations.find((o) => o.id === id) ?? null; }
  async findMembershipRole(organizationId: string, userId: string) {
    return this.find(organizationId, userId)?.role ?? null;
  }
  async listForUser(userId: string): Promise<OrganizationSummary[]> {
    return this.memberships
      .filter((m) => m.userId === userId)
      .map((m) => {
        const o = this.organizations.find((x) => x.id === m.organizationId)!;
        const memberCount = this.memberships.filter((x) => x.organizationId === o.id).length;
        return { id: o.id, name: o.name, personal: o.personal, role: m.role, memberCount };
      });
  }
  async listMembers(organizationId: string) {
    const members = await Promise.all(
      this.memberships.filter((m) => m.organizationId === organizationId).map((m) => this.findMember(organizationId, m.userId))
    );
    return members.filter((m): m is OrganizationMember => m !== null);
  }
  async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    const m = this.find(organizationId, userId);
    const user = m ? await this.users.findById(userId) : null;
    return m && user ? { userId, name: user.name, email: user.email, role: m.role, since: m.since } : null;
  }
  async addMember(organizationId: string, userId: string, role: OrganizationRole, actingAdminId: string) {
    this.requireAdmin(organizationId, actingAdminId);
    if (this.find(organizationId, userId)) throw new AlreadyMemberError();
    this.memberships.push({ organizationId, userId, role, since: new Date() });
  }
  async changeRole(organizationId: string, userId: string, role: OrganizationRole, actingAdminId: string) {
    this.requireAdmin(organizationId, actingAdminId);
    const m = this.find(organizationId, userId);
    if (!m) return;
    const previous = m.role;
    m.role = role;
    if ((await this.countAdmins(organizationId)) === 0) {
      m.role = previous;
      throw new LastAdminError();
    }
  }
  async removeMember(organizationId: string, userId: string, actingAdminId: string | null) {
    if (actingAdminId) this.requireAdmin(organizationId, actingAdminId);
    const before = this.memberships;
    this.memberships = before.filter((m) => !(m.organizationId === organizationId && m.userId === userId));
    // Como no banco: sem administrador só se ficou vazia (D69)
    if ((await this.countAdmins(organizationId)) === 0 && (await this.countMembers(organizationId)) > 0) {
      this.memberships = before;
      throw new LastAdminError();
    }
  }
  async countAdmins(organizationId: string) {
    return this.memberships.filter((m) => m.organizationId === organizationId && m.role === 'ADMIN').length;
  }
  async countMembers(organizationId: string) {
    return this.memberships.filter((m) => m.organizationId === organizationId).length;
  }
  async rename(organizationId: string, name: string, actingAdminId: string) {
    this.requireAdmin(organizationId, actingAdminId);
    const organization = this.organizations.find((o) => o.id === organizationId)!;
    if (organization.personal) throw new PersonalOrganizationRenameError();
    this.renameCalls++;
    organization.name = name;
  }
  private requireAdmin(organizationId: string, userId: string) {
    const m = this.find(organizationId, userId);
    if (!m) throw new OrganizationNotFoundError();
    if (m.role !== 'ADMIN') throw new NotOrganizationAdminError();
  }
  private find(organizationId: string, userId: string) {
    return this.memberships.find((m) => m.organizationId === organizationId && m.userId === userId);
  }
}
