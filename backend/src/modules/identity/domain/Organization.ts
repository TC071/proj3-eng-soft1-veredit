/**
 * N1 (E-01): organização, o grupo de usuários que divide a carteira de créditos e os registros.
 * Todo usuário tem uma organização pessoal, criada no cadastro, da qual é o único membro e administrador.
 */
export type OrganizationRole = 'ADMIN' | 'RECORDER' | 'VIEWER';

export interface Organization {
  id: string;
  name: string;
  /** Criada no cadastro, só com o próprio usuário */
  personal: boolean;
  createdBy: string;
}

export const ORGANIZATION_ROLES: readonly OrganizationRole[] = ['ADMIN', 'RECORDER', 'VIEWER'];

/** Uma organização na lista "minhas organizações" (E-02), com o papel de quem pediu. */
export interface OrganizationSummary {
  id: string;
  name: string;
  personal: boolean;
  role: OrganizationRole;
  memberCount: number;
}

/** Um membro na lista de membros da organização (E-02). Sem CPF nem OAB. */
export interface OrganizationMember {
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
  since: Date;
}
