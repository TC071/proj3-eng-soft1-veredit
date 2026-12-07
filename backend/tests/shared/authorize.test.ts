import { describe, expect, it, vi } from 'vitest';
import { authorize } from '../../src/shared/infra/authorize';
import { Operation } from '../../src/modules/identity/domain/Permissions';
import { AuthenticatedUser } from '../../src/modules/identity/domain/TokenPayload';

function run(operation: Operation, organizationRole: AuthenticatedUser['organizationRole'] | 'sem-usuario') {
  const user: AuthenticatedUser | undefined =
    organizationRole === 'sem-usuario'
      ? undefined
      : {
          userId: 'ana', email: 'ana@exemplo.com', accountType: 'common', sessionVersion: 0,
          organizationId: 'escritorio', jti: 'jti', expiresAt: new Date(), organizationRole,
        };
  const req: any = { user };
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  const next = vi.fn();
  authorize(operation)(req, res, next);
  return { res, next };
}

/** E-04 (D75, D76): o middleware confere a operação com o papel atual na organização ativa. */
describe('authorize (E-04)', () => {
  it('papel com a permissão passa', () => {
    expect(run('records:capture', 'RECORDER').next).toHaveBeenCalledOnce();
    expect(run('records:read', 'VIEWER').next).toHaveBeenCalledOnce();
  });

  it('consulta tentando capturar: 403 FORBIDDEN_OPERATION, com a mensagem do que falta', () => {
    const { res, next } = run('records:capture', 'VIEWER');
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: 'Seu papel nesta organização não permite capturar registros.',
      code: 'FORBIDDEN_OPERATION',
    });
  });

  it('registrador tentando conceder créditos: 403 FORBIDDEN_OPERATION', () => {
    const { res } = run('credits:grant', 'RECORDER');
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN_OPERATION');
  });

  it('quem saiu da organização ativa (papel nulo): 403 ORGANIZATION_ACCESS_ENDED, até para consultar (D72)', () => {
    const { res, next } = run('records:read', null);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('ORGANIZATION_ACCESS_ENDED');
  });

  it('sem o middleware de autenticação antes: 500, nunca deixa passar', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { res, next } = run('records:read', 'sem-usuario');
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(500);
    spy.mockRestore();
  });
});
