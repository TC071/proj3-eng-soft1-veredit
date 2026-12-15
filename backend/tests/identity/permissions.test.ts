import { describe, expect, it } from 'vitest';
import { can, Operation, PERMISSIONS } from '../../src/modules/identity/domain/Permissions';
import { OrganizationRole } from '../../src/modules/identity/domain/Organization';

/** E-04 (D75): a matriz do plano da sprint, célula por célula. */
describe('matriz de permissões (E-04)', () => {
  const expected: Record<Operation, Record<OrganizationRole, boolean>> = {
    'members:manage': { ADMIN: true, RECORDER: false, VIEWER: false },
    'organizations:manage': { ADMIN: true, RECORDER: false, VIEWER: false },
    'records:create': { ADMIN: true, RECORDER: true, VIEWER: false },
    'records:capture': { ADMIN: true, RECORDER: true, VIEWER: false },
    'records:annotate': { ADMIN: true, RECORDER: true, VIEWER: false },
    'records:read': { ADMIN: true, RECORDER: true, VIEWER: true },
    'records:share': { ADMIN: true, RECORDER: true, VIEWER: false },
    'credits:read': { ADMIN: true, RECORDER: true, VIEWER: true },
    'credits:statement': { ADMIN: true, RECORDER: false, VIEWER: false },
    'credits:grant': { ADMIN: true, RECORDER: false, VIEWER: false },
    'credits:purchase': { ADMIN: true, RECORDER: false, VIEWER: false },
  };

  it('cobre todas as operações da tabela', () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual(Object.keys(expected).sort());
  });

  for (const [operation, roles] of Object.entries(expected) as [Operation, Record<OrganizationRole, boolean>][]) {
    for (const [role, allowed] of Object.entries(roles) as [OrganizationRole, boolean][]) {
      it(`${role} ${allowed ? 'pode' : 'não pode'} ${operation}`, () => {
        expect(can(role, operation)).toBe(allowed);
      });
    }
  }

  it('papel nulo (não é membro) não pode nada', () => {
    for (const operation of Object.keys(expected) as Operation[]) {
      expect(can(null, operation)).toBe(false);
    }
  });
});
