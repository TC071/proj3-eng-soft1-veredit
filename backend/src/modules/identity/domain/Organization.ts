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
