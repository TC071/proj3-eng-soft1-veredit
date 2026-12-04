import { describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware } from '../../src/shared/infra/authMiddleware';
import { ITokenRevocationList } from '../../src/modules/identity/domain/ITokenRevocationList';
import { VerifiedToken } from '../../src/modules/identity/domain/TokenPayload';
import { LogoutUseCase } from '../../src/modules/identity/usecases/LogoutUseCase';

const token: VerifiedToken = {
  userId: 'user-1', email: 'maria@exemplo.com.br', role: 'common',
  jti: 'jti-1', expiresAt: new Date('2026-12-04T20:00:00Z'),
};

class InMemoryRevocationList implements ITokenRevocationList {
  revoked = new Map<string, { userId: string; expiresAt: Date }>();
  failing = false;
  async revoke(jti: string, userId: string, expiresAt: Date) { this.revoked.set(jti, { userId, expiresAt }); }
  async isRevoked(jti: string) {
    if (this.failing) throw new Error('banco fora do ar');
    return this.revoked.has(jti);
  }
}

function run(list: ITokenRevocationList, verified: VerifiedToken | null, header = 'Bearer abc') {
  const middleware = createAuthMiddleware({ verifyToken: () => verified }, list);
  const req: any = { headers: { authorization: header } };
  const res: any = { statusCode: 200, body: undefined };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  const next = vi.fn();
  return middleware(req, res, next).then(() => ({ req, res, next }));
}

describe('authMiddleware com a lista de bloqueio (E-10)', () => {
  it('token válido e não revogado passa, com o usuário na requisição', async () => {
    const { req, next } = await run(new InMemoryRevocationList(), token);
    expect(next).toHaveBeenCalledOnce();
    expect(req.user).toEqual(token);
  });

  it('depois do logout, o mesmo token recebe 401', async () => {
    const list = new InMemoryRevocationList();
    await new LogoutUseCase(list).execute(token);
    expect(list.revoked.get('jti-1')).toEqual({ userId: 'user-1', expiresAt: token.expiresAt });

    const { res, next } = await run(list, token);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Sessão encerrada. Entre novamente.' });
  });

  it('token com assinatura inválida, expirado ou sem jti: 401 sem consultar a lista', async () => {
    const list = new InMemoryRevocationList();
    list.failing = true; // se a lista fosse consultada, daria 503
    const { res } = await run(list, null);
    expect(res.statusCode).toBe(401);
  });

  it('sem cabeçalho ou em outro formato: 401', async () => {
    expect((await run(new InMemoryRevocationList(), token, '')).res.statusCode).toBe(401);
    expect((await run(new InMemoryRevocationList(), token, 'Basic abc')).res.statusCode).toBe(401);
  });

  it('lista de bloqueio indisponível: recusa com 503 em vez de deixar passar', async () => {
    const list = new InMemoryRevocationList();
    list.failing = true;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { res, next } = await run(list, token);
    errorSpy.mockRestore();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
  });
});
