import { describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware } from '../../src/shared/infra/authMiddleware';
import { ITokenRevocationList } from '../../src/modules/identity/domain/ITokenRevocationList';
import { InMemoryRevocationList, InMemoryUserRepository, makeUser } from './fakes';
import { VerifiedToken } from '../../src/modules/identity/domain/TokenPayload';
import { LogoutUseCase } from '../../src/modules/identity/usecases/LogoutUseCase';

const token: VerifiedToken = {
  userId: 'user-1', email: 'maria@exemplo.com.br', accountType: 'common',
  jti: 'jti-1', sessionVersion: 0, expiresAt: new Date('2026-12-04T20:00:00Z'),
};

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

  it('depois de redefinir a senha, o token com a versão de sessões antiga recebe 401 (D57)', async () => {
    const users = new InMemoryUserRepository();
    users.users.push(makeUser({ id: 'user-1' }));
    const list = new InMemoryRevocationList(users);

    expect((await run(list, token)).next).toHaveBeenCalledOnce();

    await users.updatePassword('user-1', 'hashed:nova');
    const antigo = await run(list, token);
    expect(antigo.res.statusCode).toBe(401);
    expect(antigo.res.body).toEqual({ error: 'Sessão encerrada. Entre novamente.' });

    // novo login: o token leva a versão atual
    expect((await run(list, { ...token, jti: 'jti-2', sessionVersion: 1 })).next).toHaveBeenCalledOnce();
    // usuário que não existe mais
    expect((await run(list, { ...token, userId: 'apagado', jti: 'jti-3' })).res.statusCode).toBe(401);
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
