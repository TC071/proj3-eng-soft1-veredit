/**
 * E-09 (F4): papéis da organização e o que cada um pode fazer, para mostrar ou esconder ações na tela.
 * Espelha a matriz do backend (`backend/src/modules/identity/domain/Permissions.ts`, D75).
 * É só para a interface: quem decide é o backend, que recusa com 403 o que o papel não permite.
 * Se a matriz do backend mudar, atualize esta também.
 */
export type OrganizationRole = 'ADMIN' | 'RECORDER' | 'VIEWER';

export type Operation =
  | 'members:manage'
  | 'organizations:manage'
  | 'records:create'
  | 'records:capture'
  | 'records:annotate'
  | 'records:read'
  | 'records:share'
  | 'credits:read'
  | 'credits:statement'
  | 'credits:grant'
  | 'credits:purchase';

export const PERMISSIONS: Readonly<Record<Operation, readonly OrganizationRole[]>> = {
  'members:manage': ['ADMIN'],
  'organizations:manage': ['ADMIN'],
  'records:create': ['ADMIN', 'RECORDER'],
  'records:capture': ['ADMIN', 'RECORDER'],
  'records:annotate': ['ADMIN', 'RECORDER'],
  'records:read': ['ADMIN', 'RECORDER', 'VIEWER'],
  'records:share': ['ADMIN', 'RECORDER'],
  'credits:read': ['ADMIN', 'RECORDER', 'VIEWER'],
  'credits:statement': ['ADMIN'],
  'credits:grant': ['ADMIN'],
  'credits:purchase': ['ADMIN'],
};

/** O papel permite a operação? Papel nulo (a pessoa não é mais membro, D72) nunca permite. */
export function can(role: OrganizationRole | null | undefined, operation: Operation): boolean {
  return role != null && PERMISSIONS[operation].includes(role);
}

export const ROLE_LABELS: Readonly<Record<OrganizationRole, string>> = {
  ADMIN: 'Administrador',
  RECORDER: 'Registrador',
  VIEWER: 'Consulta',
};

export const ROLE_OPTIONS: readonly OrganizationRole[] = ['ADMIN', 'RECORDER', 'VIEWER'];
