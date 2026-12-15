import { OrganizationRole } from './Organization';

/**
 * E-04 (ADR 5, D75): operações que dependem do papel na organização.
 * Os papéis são do módulo de identidade; os outros módulos usam só esta tabela e o `can`.
 */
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

/**
 * Matriz de permissões do plano da sprint (E-04). A única fonte da regra: o middleware
 * `authorize` e o `OrganizationAccess` (membros) consultam esta tabela.
 * - Criar e capturar são a linha "Capturar" da matriz.
 * - Anotações (título e referência, C-13) seguem a captura: o perfil de consulta só lê (D77).
 * - Saldo: todos os membros veem; extrato: só o administrador, porque mostra os registros e os autores
 *   de cada captura, que nem todos podem ver (E-05). D85.
 */
export const PERMISSIONS: Readonly<Record<Operation, readonly OrganizationRole[]>> = {
  'members:manage': ['ADMIN'],
  // D107: editar a organização (hoje, renomear). Separada de members:manage (princípio I)
  'organizations:manage': ['ADMIN'],
  'records:create': ['ADMIN', 'RECORDER'],
  'records:capture': ['ADMIN', 'RECORDER'],
  'records:annotate': ['ADMIN', 'RECORDER'],
  'records:read': ['ADMIN', 'RECORDER', 'VIEWER'],
  'records:share': ['ADMIN', 'RECORDER'],
  'credits:read': ['ADMIN', 'RECORDER', 'VIEWER'],
  'credits:statement': ['ADMIN'],
  'credits:grant': ['ADMIN'],
  // R4 (P2): comprar créditos para a carteira da organização ativa, e resolver compras de qualquer membro
  'credits:purchase': ['ADMIN'],
};

/** O papel permite a operação? Papel nulo (a pessoa não é membro) nunca permite. */
export function can(role: OrganizationRole | null | undefined, operation: Operation): boolean {
  return role != null && PERMISSIONS[operation].includes(role);
}
