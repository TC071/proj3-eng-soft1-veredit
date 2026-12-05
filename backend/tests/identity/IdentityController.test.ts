import { describe, expect, it, vi } from 'vitest';
import { IdentityController } from '../../src/modules/identity/infra/IdentityController';
import { InvalidCredentialsError } from '../../src/modules/identity/domain/InvalidCredentialsError';
import {
  MissingPersonalOrganizationError,
  OrganizationNotFoundError,
  SessionEndedError,
} from '../../src/modules/identity/domain/OrganizationErrors';

/** E-03: status do login e da troca de organização (D73). */

function fakeResponse() {
  const res: any = { statusCode: 0, body: undefined };
  res.status = (code: number) => ((res.statusCode = code), res);
  res.json = (body: unknown) => ((res.body = body), res);
  return res;
}

function controller(loginError?: Error, switchError?: Error) {
  const login = { execute: vi.fn(async () => { if (loginError) throw loginError; return { token: 't' }; }) };
  const switcher = { execute: vi.fn(async () => { if (switchError) throw switchError; return { token: 't2' }; }) };
  const unused = {} as any;
  return {
    switcher,
    controller: new IdentityController(unused, login as any, unused, unused, unused, unused, switcher as any),
  };
}

async function callLogin(error?: Error) {
  const res = fakeResponse();
  await controller(error).controller.login({ body: { email: 'a@b.com', password: 'x' } } as any, res);
  return res;
}

async function callSwitch(organizationId: string, error?: Error) {
  const res = fakeResponse();
  const built = controller(undefined, error);
  await built.controller.switchOrganization({ body: { organizationId }, user: { userId: 'u' } } as any, res);
  return { res, switcher: built.switcher };
}

const ORG = '0b1f6c1e-6f43-4c43-9d55-0f6f2f1d7a10';

describe('IdentityController (E-03)', () => {
  it('login: só credenciais inválidas respondem 401', async () => {
    expect(await callLogin(new InvalidCredentialsError())).toMatchObject({ statusCode: 401, body: { error: 'Credenciais inválidas.' } });
  });

  it.each([new MissingPersonalOrganizationError('u'), new TypeError('x is not a function')])(
    'login: outro erro (%s) responde 500 sem a mensagem interna',
    async (error) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const res = await callLogin(error);
      errorSpy.mockRestore();
      expect(res).toMatchObject({ statusCode: 500, body: { error: 'Não foi possível realizar o login.' } });
    }
  );

  it('troca: id fora do formato responde 404 sem chamar o caso de uso', async () => {
    const { res, switcher } = await callSwitch('xyz');
    expect(res.statusCode).toBe(404);
    expect(switcher.execute).not.toHaveBeenCalled();
  });

  it('troca: não-membro 404, token já consumido 401, sucesso 200', async () => {
    expect((await callSwitch(ORG, new OrganizationNotFoundError())).res.statusCode).toBe(404);
    expect((await callSwitch(ORG, new SessionEndedError())).res).toMatchObject({
      statusCode: 401,
      body: { error: 'Sessão encerrada. Entre novamente.' },
    });
    expect((await callSwitch(ORG)).res.statusCode).toBe(200);
  });
});
