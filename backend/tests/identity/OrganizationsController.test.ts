import { describe, expect, it } from 'vitest';
import { OrganizationsController } from '../../src/modules/identity/infra/OrganizationsController';
import {
  AccountNotFoundError,
  AlreadyMemberError,
  ConcurrentMembershipChangeError,
  LastAdminError,
  MemberNotFoundError,
  NotOrganizationAdminError,
  OrganizationNotFoundError,
  OrganizationManageForbiddenError,
  PersonalOrganizationError,
  PersonalOrganizationRenameError,
} from '../../src/modules/identity/domain/OrganizationErrors';

/** E-02: o controller traduz os erros de domínio para os status da API (D66 a D69). */

const ORG = '0b1f6c1e-6f43-4c43-9d55-0f6f2f1d7a10';
const MEMBER = '7a7e3f0c-4a51-4b8f-8a1e-3b7f0b3c2d11';

function fakeResponse() {
  const res: any = { statusCode: 0, body: undefined };
  res.status = (code: number) => ((res.statusCode = code), res);
  res.json = (body: unknown) => ((res.body = body), res);
  res.end = () => res;
  return res;
}

/** Controller cujos casos de uso lançam o erro dado (ou devolvem um valor vazio). */
function controllerThrowing(error?: Error) {
  const useCase = { execute: async () => { if (error) throw error; return []; } } as any;
  return new OrganizationsController(useCase, useCase, useCase, useCase, useCase, useCase, useCase);
}

async function callRename(error: Error | undefined, organizationId = ORG) {
  const res = fakeResponse();
  const req: any = { params: { organizationId }, body: { name: 'Novo nome' }, user: { userId: 'quem-pede' } };
  await controllerThrowing(error).rename(req, res);
  return res;
}

async function callChangeRole(error: Error | undefined, params = { organizationId: ORG, userId: MEMBER }) {
  const res = fakeResponse();
  const req: any = { params, body: { role: 'VIEWER' }, user: { userId: 'quem-pede' } };
  await controllerThrowing(error).changeRole(req, res);
  return res;
}

describe('OrganizationsController (E-02)', () => {
  it.each([
    [new OrganizationNotFoundError(), 404],
    [new MemberNotFoundError(), 404],
    [new AccountNotFoundError(), 404],
    [new NotOrganizationAdminError(), 403],
    [new AlreadyMemberError(), 409],
    [new PersonalOrganizationError(), 409],
    [new LastAdminError(), 409],
    [new ConcurrentMembershipChangeError(), 409],
  ])('%s responde %i com a mensagem do erro', async (error, status) => {
    const res = await callChangeRole(error);
    expect(res.statusCode).toBe(status);
    // D76/D107: a recusa por papel leva o código FORBIDDEN_OPERATION
    expect(res.body).toEqual(status === 403 ? { error: error.message, code: 'FORBIDDEN_OPERATION' } : { error: error.message });
  });

  it('erro inesperado responde 500 sem a mensagem interna', async () => {
    const res = await callChangeRole(new Error('relation "identidade.memberships" does not exist'));
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Não foi possível mudar o papel.' });
  });

  it('ids fora do formato UUID respondem 404 sem chamar o caso de uso', async () => {
    const boom = new Error('não deveria ser chamado');
    expect((await callChangeRole(boom, { organizationId: 'xyz', userId: MEMBER })).statusCode).toBe(404);
    const res = await callChangeRole(boom, { organizationId: ORG, userId: "1' OR 1=1" });
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: new MemberNotFoundError().message });
  });

  it('sucesso responde 200', async () => {
    expect((await callChangeRole(undefined)).statusCode).toBe(200);
  });

  describe('renomear (D107)', () => {
    it('sucesso responde 200 com a organização', async () => {
      const res = await callRename(undefined);
      expect(res.statusCode).toBe(200);
      expect(res.body).toHaveProperty('organization');
    });

    it('organização pessoal responde 400 com a mensagem', async () => {
      const res = await callRename(new PersonalOrganizationRenameError());
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error: new PersonalOrganizationRenameError().message });
    });

    it('membro sem a permissão responde 403 com FORBIDDEN_OPERATION (D76)', async () => {
      const res = await callRename(new OrganizationManageForbiddenError());
      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({ error: 'Só o administrador pode editar esta organização.', code: 'FORBIDDEN_OPERATION' });
    });

    it('não-membro responde 404; id fora do formato também, sem chamar o caso de uso', async () => {
      expect((await callRename(new OrganizationNotFoundError())).statusCode).toBe(404);
      expect((await callRename(new Error('não deveria ser chamado'), 'xyz')).statusCode).toBe(404);
    });

    it('erro inesperado responde 500 sem a mensagem interna', async () => {
      const res = await callRename(new Error('falha do banco'));
      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Não foi possível renomear a organização.' });
    });
  });
});
