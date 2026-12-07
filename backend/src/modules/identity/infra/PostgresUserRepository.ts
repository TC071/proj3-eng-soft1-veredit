import { Pool } from 'pg';
import { IUserRepository } from '../domain/IUserRepository';
import { Organization } from '../domain/Organization';
import { User } from '../domain/User';

export class PostgresUserRepository implements IUserRepository {
  constructor(private readonly pool: Pool) {}

  public async findByCpf(cpf: string): Promise<User | null> {
    const res = await this.pool.query(
      'SELECT id, name, email, password_hash, account_type, cpf, oab, session_version, created_at, updated_at FROM identidade.users WHERE cpf = $1',
      [cpf]
    );

    if (res.rows.length === 0) return null;
    return this.mapToDomain(res.rows[0]);
  }

  public async findById(id: string): Promise<User | null> {
    const res = await this.pool.query(
      'SELECT id, name, email, password_hash, account_type, cpf, oab, session_version, created_at, updated_at FROM identidade.users WHERE id = $1',
      [id]
    );

    if (res.rows.length === 0) return null;
    return this.mapToDomain(res.rows[0]);
  }

  public async findByIds(ids: string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    const res = await this.pool.query(
      'SELECT id, name, email, password_hash, account_type, cpf, oab, session_version, created_at, updated_at FROM identidade.users WHERE id = ANY($1)',
      [ids]
    );
    return res.rows.map((row) => this.mapToDomain(row));
  }

  public async findByEmailIgnoringCase(email: string): Promise<User | null> {
    const res = await this.pool.query(
      `SELECT id, name, email, password_hash, account_type, cpf, oab, session_version, created_at, updated_at
         FROM identidade.users
        WHERE LOWER(email) = LOWER($1)
        LIMIT 1`,
      [email]
    );

    if (res.rows.length === 0) return null;
    return this.mapToDomain(res.rows[0]);
  }

  public async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.pool.query(
      'UPDATE identidade.users SET password_hash = $2, session_version = session_version + 1, updated_at = now() WHERE id = $1',
      [userId, passwordHash]
    );
  }

  public async saveWithPersonalOrganization(user: User, organization: Organization): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO identidade.users (id, name, email, password_hash, account_type, cpf, oab, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          user.id,
          user.name,
          user.email,
          user.passwordHash,
          user.accountType,
          user.cpf,
          user.oab || null,
          user.createdAt,
          user.updatedAt,
        ]
      );
      await client.query(
        `INSERT INTO identidade.organizations (id, name, personal, created_by) VALUES ($1, $2, $3, $4)`,
        [organization.id, organization.name, organization.personal, organization.createdBy]
      );
      await client.query(
        `INSERT INTO identidade.memberships (organization_id, user_id, role) VALUES ($1, $2, 'ADMIN')`,
        [organization.id, user.id]
      );
      // O banco confere no COMMIT que a organização tem administrador (trigger adiado)
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private mapToDomain(row: any): User {
    return new User({
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      accountType: row.account_type,
      cpf: row.cpf,
      oab: row.oab || undefined,
      sessionVersion: row.session_version ?? 0,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}

