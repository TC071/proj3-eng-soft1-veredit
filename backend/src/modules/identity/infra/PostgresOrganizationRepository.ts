import { DatabaseError, Pool, PoolClient } from 'pg';
import { IOrganizationRepository } from '../domain/IOrganizationRepository';
import { Organization, OrganizationMember, OrganizationRole, OrganizationSummary } from '../domain/Organization';
import { AlreadyMemberError, LastAdminError } from '../domain/OrganizationErrors';

/** E-01 e E-02: organizações e membros em identidade.organizations e identidade.memberships. */
export class PostgresOrganizationRepository implements IOrganizationRepository {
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

  public async addMember(organizationId: string, userId: string, role: OrganizationRole): Promise<void> {
    try {
      await this.pool.query(
        'INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ($1, $2, $3)',
        [organizationId, userId, role]
      );
    } catch (err) {
      // Dois pedidos simultâneos para a mesma pessoa: a chave (organização, usuário) barra o segundo
      if (err instanceof DatabaseError && err.code === '23505') throw new AlreadyMemberError();
      throw err;
    }
  }

  public async changeRole(organizationId: string, userId: string, role: OrganizationRole): Promise<void> {
    await this.changeMembers(
      'UPDATE identidade.memberships SET role = $3 WHERE organization_id = $1 AND user_id = $2',
      [organizationId, userId, role]
    );
  }

  public async removeMember(organizationId: string, userId: string): Promise<void> {
    await this.changeMembers('DELETE FROM identidade.memberships WHERE organization_id = $1 AND user_id = $2', [
      organizationId,
      userId,
    ]);
  }

  public async countAdmins(organizationId: string): Promise<number> {
    const res = await this.pool.query(
      `SELECT count(*)::int AS admins FROM identidade.memberships WHERE organization_id = $1 AND role = 'ADMIN'`,
      [organizationId]
    );
    return res.rows[0].admins;
  }

  /**
   * Rebaixar ou remover membro. O caso de uso já confere o último administrador antes; aqui fica
   * a rede de segurança para dois pedidos simultâneos (D69). A conferência do banco é um trigger
   * adiado, que só roda no COMMIT: por isso a transação explícita, para o erro sair neste método.
   */
  private async changeMembers(sql: string, params: unknown[]): Promise<void> {
    try {
      await this.inTransaction((client) => client.query(sql, params));
    } catch (err) {
      if (isNoAdminLeftError(err)) throw new LastAdminError();
      throw err;
    }
  }

  private async inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      // Um COMMIT que falhou já desfez a transação; o ROLLBACK extra só gera um aviso
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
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
