import { DatabaseError, Pool, PoolClient } from 'pg';
import { can } from '../domain/Permissions';
import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { IOrganizationRenamer } from '../domain/IOrganizationRenamer';
import { Organization, OrganizationMember, OrganizationRole, OrganizationSummary } from '../domain/Organization';
import {
  AlreadyMemberError,
  ConcurrentMembershipChangeError,
  LastAdminError,
  NotOrganizationAdminError,
  OrganizationManageForbiddenError,
  OrganizationNotFoundError,
  PersonalOrganizationRenameError,
} from '../domain/OrganizationErrors';

/**
 * E-01 e E-02: organizações e membros em identidade.organizations e identidade.memberships.
 * D107: também renomeia (IOrganizationRenamer, interface separada pelo princípio I).
 */
export class PostgresOrganizationRepository implements IOrganizationRepository, IOrganizationRenamer {
  constructor(private readonly pool: Pool) {}

  public async findPersonalOrganizationId(userId: string): Promise<string | null> {
    const res = await this.pool.query(
      'SELECT id FROM identidade.organizations WHERE created_by = $1 AND personal',
      [userId]
    );
    return res.rows[0]?.id ?? null;
  }

  public async createWithAdmin(organization: Organization): Promise<void> {
    // O banco exige o administrador na mesma transação (trigger adiado, D63)
    await this.inTransaction(async (client) => {
      await client.query(
        'INSERT INTO identidade.organizations (id, name, personal, created_by) VALUES ($1, $2, $3, $4)',
        [organization.id, organization.name, organization.personal, organization.createdBy]
      );
      await client.query(
        `INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ($1, $2, 'ADMIN')`,
        [organization.id, organization.createdBy]
      );
    });
  }

  public async findById(organizationId: string): Promise<Organization | null> {
    const res = await this.pool.query(
      'SELECT id, name, personal, created_by FROM identidade.organizations WHERE id = $1',
      [organizationId]
    );
    const row = res.rows[0];
    return row ? { id: row.id, name: row.name, personal: row.personal, createdBy: row.created_by } : null;
  }

  public async findMembershipRole(organizationId: string, userId: string): Promise<OrganizationRole | null> {
    const res = await this.pool.query(
      'SELECT role FROM identidade.memberships WHERE organization_id = $1 AND user_id = $2',
      [organizationId, userId]
    );
    return res.rows[0]?.role ?? null;
  }

  public async listForUser(userId: string): Promise<OrganizationSummary[]> {
    const res = await this.pool.query(
      `SELECT o.id, o.name, o.personal, m.role,
              (SELECT count(*) FROM identidade.memberships x WHERE x.organization_id = o.id)::int AS member_count
         FROM identidade.memberships m
         JOIN identidade.organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1
        ORDER BY o.personal DESC, lower(o.name), o.id`,
      [userId]
    );
    return res.rows.map((row) => ({
      id: row.id,
      name: row.name,
      personal: row.personal,
      role: row.role,
      memberCount: row.member_count,
    }));
  }

  public async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    const res = await this.pool.query(
      `${MEMBER_SELECT}
        WHERE m.organization_id = $1
        ORDER BY CASE m.role WHEN 'ADMIN' THEN 0 WHEN 'RECORDER' THEN 1 ELSE 2 END, lower(u.name), u.id`,
      [organizationId]
    );
    return res.rows.map(mapMember);
  }

  public async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    const res = await this.pool.query(`${MEMBER_SELECT} WHERE m.organization_id = $1 AND m.user_id = $2`, [
      organizationId,
      userId,
    ]);
    return res.rows[0] ? mapMember(res.rows[0]) : null;
  }

  public async addMember(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    actingAdminId: string
  ): Promise<void> {
    await this.changeMembers(
      organizationId,
      actingAdminId,
      'INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ($1, $2, $3)',
      [organizationId, userId, role]
    );
  }

  public async changeRole(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    actingAdminId: string
  ): Promise<void> {
    await this.changeMembers(
      organizationId,
      actingAdminId,
      'UPDATE identidade.memberships SET role = $3 WHERE organization_id = $1 AND user_id = $2',
      [organizationId, userId, role]
    );
  }

  public async removeMember(organizationId: string, userId: string, actingAdminId: string | null): Promise<void> {
    await this.changeMembers(
      organizationId,
      actingAdminId,
      'DELETE FROM identidade.memberships WHERE organization_id = $1 AND user_id = $2',
      [organizationId, userId]
    );
  }

  public async countAdmins(organizationId: string): Promise<number> {
    const res = await this.pool.query(
      `SELECT count(*)::int AS admins FROM identidade.memberships WHERE organization_id = $1 AND role = 'ADMIN'`,
      [organizationId]
    );
    return res.rows[0].admins;
  }

  public async countMembers(organizationId: string): Promise<number> {
    const res = await this.pool.query(
      'SELECT count(*)::int AS members FROM identidade.memberships WHERE organization_id = $1',
      [organizationId]
    );
    return res.rows[0].members;
  }

  /**
   * D107: renomeia numa transação, conferindo de novo a permissão de quem pediu (D66) com a linha
   * dele travada até o fim, como nas alterações de membros. A organização pessoal fica de fora
   * também no SQL (o trigger do D63 só trava id, personal e created_by; o nome pode mudar).
   */
  public async rename(organizationId: string, name: string, actingAdminId: string): Promise<void> {
    try {
      await this.inTransaction(async (client) => {
        const membership = await client.query(
          'SELECT role FROM identidade.memberships WHERE organization_id = $1 AND user_id = $2 FOR SHARE',
          [organizationId, actingAdminId]
        );
        if (membership.rows.length === 0) throw new OrganizationNotFoundError();
        if (!can(membership.rows[0].role, 'organizations:manage')) throw new OrganizationManageForbiddenError();
        const updated = await client.query(
          'UPDATE identidade.organizations SET name = $2 WHERE id = $1 AND NOT personal',
          [organizationId, name]
        );
        if (updated.rowCount === 0) throw new PersonalOrganizationRenameError();
      });
    } catch (err) {
      if (err instanceof DatabaseError && err.code === '40P01') throw new ConcurrentMembershipChangeError(); // impasse
      throw err;
    }
  }

  /**
   * Alteração de membros numa transação:
   * 1. confere que quem pediu ainda é ADMIN e trava a linha dele (FOR SHARE) até o fim (D66);
   * 2. faz a alteração;
   * 3. no COMMIT, o trigger adiado confere que a organização não ficou sem administrador.
   *    O caso de uso já confere antes, para dar a mensagem; aqui fica a rede de segurança para
   *    pedidos simultâneos (D69). Por isso a transação explícita: o erro sai neste método.
   */
  private async changeMembers(
    organizationId: string,
    actingAdminId: string | null,
    sql: string,
    params: unknown[]
  ): Promise<void> {
    try {
      await this.inTransaction(async (client) => {
        if (actingAdminId) {
          const res = await client.query(
            'SELECT role FROM identidade.memberships WHERE organization_id = $1 AND user_id = $2 FOR SHARE',
            [organizationId, actingAdminId]
          );
          if (res.rows.length === 0) throw new OrganizationNotFoundError();
          // A mesma regra da matriz (D75, D78), conferida de novo dentro da transação (D69)
          if (!can(res.rows[0].role, 'members:manage')) throw new NotOrganizationAdminError();
        }
        await client.query(sql, params);
      });
    } catch (err) {
      if (isNoAdminLeftError(err)) throw new LastAdminError();
      if (err instanceof DatabaseError && err.code === '23505') throw new AlreadyMemberError(); // mesma pessoa duas vezes
      if (err instanceof DatabaseError && err.code === '40P01') throw new ConcurrentMembershipChangeError(); // impasse
      throw err;
    }
  }

  private async inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let result: T;
    try {
      await client.query('BEGIN');
      result = await work(client);
      await client.query('COMMIT');
    } catch (err) {
      // Um COMMIT que falhou já desfez a transação; o ROLLBACK extra só gera um aviso.
      // Se nem o ROLLBACK funcionar, a conexão caiu: é descartada em vez de voltar ao pool
      let broken: Error | undefined;
      await client.query('ROLLBACK').catch((rollbackErr: Error) => {
        broken = rollbackErr;
      });
      client.release(broken);
      throw err;
    }
    client.release();
    return result;
  }
}

const MEMBER_SELECT = `
  SELECT m.user_id, u.name, u.email, m.role, m.created_at
    FROM identidade.memberships m
    JOIN identidade.users u ON u.id = m.user_id`;

function mapMember(row: any): OrganizationMember {
  return { userId: row.user_id, name: row.name, email: row.email, role: row.role, since: row.created_at };
}

/** Erro do trigger "nunca sem administrador" (identidade.ensure_organization_has_admin, D63). */
function isNoAdminLeftError(err: unknown): boolean {
  return (
    err instanceof DatabaseError &&
    err.code === '23000' &&
    (err.where ?? '').includes('ensure_organization_has_admin')
  );
}
