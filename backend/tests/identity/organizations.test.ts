import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryOrganizationRepository, InMemoryUserRepository, makeUser } from './fakes';
import { CreateOrganizationUseCase } from '../../src/modules/identity/usecases/CreateOrganizationUseCase';
import { ListMyOrganizationsUseCase } from '../../src/modules/identity/usecases/ListMyOrganizationsUseCase';
import { ListMembersUseCase } from '../../src/modules/identity/usecases/ListMembersUseCase';
import { AddMemberUseCase } from '../../src/modules/identity/usecases/AddMemberUseCase';
import { ChangeMemberRoleUseCase } from '../../src/modules/identity/usecases/ChangeMemberRoleUseCase';
import { RemoveMemberUseCase } from '../../src/modules/identity/usecases/RemoveMemberUseCase';
import { RenameOrganizationUseCase } from '../../src/modules/identity/usecases/RenameOrganizationUseCase';
import {
  AccountNotFoundError,
  AlreadyMemberError,
  LastAdminError,
  MemberNotFoundError,
  NotOrganizationAdminError,
  OrganizationManageForbiddenError,
  OrganizationNotFoundError,
  PersonalOrganizationError,
  PersonalOrganizationRenameError,
} from '../../src/modules/identity/domain/OrganizationErrors';

/** E-02: regras da gestão de organizações e membros (D66 a D70). */
describe('organizações e membros (E-02)', () => {
  let users: InMemoryUserRepository;
  let orgs: InMemoryOrganizationRepository;
  let create: CreateOrganizationUseCase;
  let addMember: AddMemberUseCase;
  let changeRole: ChangeMemberRoleUseCase;
  let removeMember: RemoveMemberUseCase;
  let listMembers: ListMembersUseCase;
  let orgId: string;

  // ana: administradora; bia: registradora; caio: consulta; davi: fora da organização
  beforeEach(async () => {
    users = new InMemoryUserRepository();
    users.users.push(
      makeUser({ id: 'ana', name: 'Ana', email: 'ana@exemplo.com' }),
      makeUser({ id: 'bia', name: 'Bia', email: 'bia@exemplo.com' }),
      makeUser({ id: 'caio', name: 'Caio', email: 'caio@exemplo.com' }),
      makeUser({ id: 'davi', name: 'Davi', email: 'davi@exemplo.com' })
    );
    orgs = new InMemoryOrganizationRepository(users);
    await orgs.createWithAdmin({ id: 'pessoal-ana', name: 'Ana', personal: true, createdBy: 'ana' });

    create = new CreateOrganizationUseCase(orgs);
    addMember = new AddMemberUseCase(orgs, users);
    changeRole = new ChangeMemberRoleUseCase(orgs);
    removeMember = new RemoveMemberUseCase(orgs);
    listMembers = new ListMembersUseCase(orgs);

    orgId = (await create.execute({ userId: 'ana', name: 'Escritório' })).id;
    await addMember.execute({ organizationId: orgId, userId: 'ana', email: 'bia@exemplo.com', role: 'RECORDER' });
    await addMember.execute({ organizationId: orgId, userId: 'ana', email: 'caio@exemplo.com', role: 'VIEWER' });
  });

  describe('criar e listar', () => {
    it('quem cria vira administrador, e a organização aparece na lista dele com o papel', async () => {
      const created = await create.execute({ userId: 'davi', name: 'Nova' });
      expect(created).toMatchObject({ name: 'Nova', personal: false, role: 'ADMIN', memberCount: 1 });
      expect(await new ListMyOrganizationsUseCase(orgs).execute('davi')).toEqual([created]);
    });

    it('a lista de membros vale para qualquer membro e mostra o papel de cada um', async () => {
      const members = await listMembers.execute({ organizationId: orgId, userId: 'caio' });
      expect(members.map((m) => [m.userId, m.role])).toEqual([
        ['ana', 'ADMIN'],
        ['bia', 'RECORDER'],
        ['caio', 'VIEWER'],
      ]);
      expect(members[0]).not.toHaveProperty('cpf');
    });
  });

  describe('acesso (D66)', () => {
    it('quem não é membro recebe "não encontrada", igual a uma organização que não existe', async () => {
      await expect(listMembers.execute({ organizationId: orgId, userId: 'davi' })).rejects.toBeInstanceOf(OrganizationNotFoundError);
      await expect(listMembers.execute({ organizationId: 'nao-existe', userId: 'ana' })).rejects.toBeInstanceOf(
        OrganizationNotFoundError
      );
      await expect(
        addMember.execute({ organizationId: orgId, userId: 'davi', email: 'davi@exemplo.com', role: 'ADMIN' })
      ).rejects.toBeInstanceOf(OrganizationNotFoundError);
    });

    it.each(['bia', 'caio'])('membro que não é administrador (%s) não gerencia membros', async (userId) => {
      await expect(
        addMember.execute({ organizationId: orgId, userId, email: 'davi@exemplo.com', role: 'VIEWER' })
      ).rejects.toBeInstanceOf(NotOrganizationAdminError);
      await expect(changeRole.execute({ organizationId: orgId, userId, memberId: 'caio', role: 'ADMIN' })).rejects.toBeInstanceOf(
        NotOrganizationAdminError
      );
      await expect(removeMember.execute({ organizationId: orgId, userId, memberId: 'ana' })).rejects.toBeInstanceOf(
        NotOrganizationAdminError
      );
    });

    it('um rebaixamento vale no próximo pedido', async () => {
      await addMember.execute({ organizationId: orgId, userId: 'ana', email: 'davi@exemplo.com', role: 'ADMIN' });
      await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'davi', role: 'VIEWER' });
      await expect(changeRole.execute({ organizationId: orgId, userId: 'davi', memberId: 'bia', role: 'ADMIN' })).rejects.toBeInstanceOf(
        NotOrganizationAdminError
      );
    });
  });

  describe('adicionar (D67)', () => {
    it('adiciona uma conta cadastrada pelo e-mail, sem diferenciar maiúsculas', async () => {
      const member = await addMember.execute({ organizationId: orgId, userId: 'ana', email: 'DAVI@exemplo.com', role: 'VIEWER' });
      expect(member).toMatchObject({ userId: 'davi', name: 'Davi', role: 'VIEWER' });
    });

    it('recusa e-mail sem conta e quem já é membro', async () => {
      await expect(
        addMember.execute({ organizationId: orgId, userId: 'ana', email: 'ninguem@exemplo.com', role: 'VIEWER' })
      ).rejects.toBeInstanceOf(AccountNotFoundError);
      await expect(
        addMember.execute({ organizationId: orgId, userId: 'ana', email: 'bia@exemplo.com', role: 'ADMIN' })
      ).rejects.toBeInstanceOf(AlreadyMemberError);
    });
  });

  describe('organização pessoal (D68)', () => {
    it('não recebe membros, não muda papéis e não se sai dela', async () => {
      await expect(
        addMember.execute({ organizationId: 'pessoal-ana', userId: 'ana', email: 'bia@exemplo.com', role: 'VIEWER' })
      ).rejects.toBeInstanceOf(PersonalOrganizationError);
      await expect(
        changeRole.execute({ organizationId: 'pessoal-ana', userId: 'ana', memberId: 'ana', role: 'VIEWER' })
      ).rejects.toBeInstanceOf(PersonalOrganizationError);
      await expect(removeMember.execute({ organizationId: 'pessoal-ana', userId: 'ana', memberId: 'ana' })).rejects.toBeInstanceOf(
        PersonalOrganizationError
      );
    });
  });

  describe('papéis e remoção (D69)', () => {
    it('o administrador muda o papel de um membro', async () => {
      const member = await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'caio', role: 'RECORDER' });
      expect(member.role).toBe('RECORDER');
    });

    it('o último administrador não se rebaixa, não sai e não é removido', async () => {
      await expect(changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana', role: 'VIEWER' })).rejects.toBeInstanceOf(
        LastAdminError
      );
      await expect(removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana' })).rejects.toBeInstanceOf(
        LastAdminError
      );
      expect(await orgs.findMembershipRole(orgId, 'ana')).toBe('ADMIN');
    });

    it('com outro administrador, o primeiro pode se rebaixar ou sair', async () => {
      await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'bia', role: 'ADMIN' });
      await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana', role: 'VIEWER' });
      await changeRole.execute({ organizationId: orgId, userId: 'bia', memberId: 'ana', role: 'ADMIN' });
      await removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana' });
      expect(await orgs.findMembershipRole(orgId, 'ana')).toBeNull();
    });

    it('um administrador remove outro administrador, se sobrar algum', async () => {
      await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'bia', role: 'ADMIN' });
      await removeMember.execute({ organizationId: orgId, userId: 'bia', memberId: 'ana' });
      expect(await orgs.countAdmins(orgId)).toBe(1);
    });

    it('quem foi posto como administrador sem querer consegue sair: a organização fica vazia', async () => {
      // davi cria uma organização, põe a ana como administradora e sai (revisão do PR #32)
      const unwanted = (await create.execute({ userId: 'davi', name: 'Indesejada' })).id;
      await addMember.execute({ organizationId: unwanted, userId: 'davi', email: 'ana@exemplo.com', role: 'ADMIN' });
      await removeMember.execute({ organizationId: unwanted, userId: 'davi', memberId: 'davi' });

      await removeMember.execute({ organizationId: unwanted, userId: 'ana', memberId: 'ana' });
      expect(await orgs.countMembers(unwanted)).toBe(0);
      expect((await new ListMyOrganizationsUseCase(orgs).execute('ana')).map((o) => o.id)).not.toContain(unwanted);
    });

    it('o último administrador com outros membros não sai: remove os demais ou promove alguém antes', async () => {
      await removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'bia' });
      await expect(removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana' })).rejects.toBeInstanceOf(
        LastAdminError
      );
      await removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'caio' });
      await removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana' });
      expect(await orgs.countMembers(orgId)).toBe(0);
    });

    it('qualquer membro sai por conta própria', async () => {
      await removeMember.execute({ organizationId: orgId, userId: 'caio', memberId: 'caio' });
      await expect(listMembers.execute({ organizationId: orgId, userId: 'caio' })).rejects.toBeInstanceOf(OrganizationNotFoundError);
    });

    it('alterar ou remover quem não é membro responde "não encontrado"', async () => {
      await expect(changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'davi', role: 'VIEWER' })).rejects.toBeInstanceOf(
        MemberNotFoundError
      );
      await expect(removeMember.execute({ organizationId: orgId, userId: 'ana', memberId: 'davi' })).rejects.toBeInstanceOf(
        MemberNotFoundError
      );
    });

    it('manter o mesmo papel não altera nada', async () => {
      const member = await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'ana', role: 'ADMIN' });
      expect(member.role).toBe('ADMIN');
    });
  });

  describe('renomear a organização (D107)', () => {
    let rename: RenameOrganizationUseCase;
    beforeEach(() => {
      rename = new RenameOrganizationUseCase(orgs, orgs);
    });

    it('o administrador renomeia e recebe a organização no formato da lista', async () => {
      const renamed = await rename.execute({ organizationId: orgId, userId: 'ana', name: 'Escritório Central' });
      expect(renamed).toEqual({ id: orgId, name: 'Escritório Central', personal: false, role: 'ADMIN', memberCount: 3 });
      const mine = await new ListMyOrganizationsUseCase(orgs).execute('bia');
      expect(mine.find((o) => o.id === orgId)?.name).toBe('Escritório Central');
    });

    it.each(['bia', 'caio'])('%s (registrador ou consulta) recebe 403 e o nome não muda', async (userId) => {
      const attempt = rename.execute({ organizationId: orgId, userId, name: 'Outro' });
      await expect(attempt).rejects.toBeInstanceOf(OrganizationManageForbiddenError);
      await expect(attempt).rejects.toBeInstanceOf(NotOrganizationAdminError);
      expect((await orgs.findById(orgId))?.name).toBe('Escritório');
      expect(orgs.renameCalls).toBe(0);
    });

    it('quem não é membro e organização inexistente recebem "não encontrada" (D66)', async () => {
      await expect(rename.execute({ organizationId: orgId, userId: 'davi', name: 'Outro' })).rejects.toBeInstanceOf(
        OrganizationNotFoundError
      );
      await expect(rename.execute({ organizationId: 'nao-existe', userId: 'ana', name: 'Outro' })).rejects.toBeInstanceOf(
        OrganizationNotFoundError
      );
      expect(orgs.renameCalls).toBe(0);
    });

    it('a organização pessoal não é renomeada (D63, D68)', async () => {
      await expect(rename.execute({ organizationId: 'pessoal-ana', userId: 'ana', name: 'Outro' })).rejects.toBeInstanceOf(
        PersonalOrganizationRenameError
      );
      expect((await orgs.findById('pessoal-ana'))?.name).toBe('Ana');
    });

    it('o mesmo nome responde sem gravar', async () => {
      const same = await rename.execute({ organizationId: orgId, userId: 'ana', name: 'Escritório' });
      expect(same).toMatchObject({ name: 'Escritório', role: 'ADMIN' });
      expect(orgs.renameCalls).toBe(0);
    });

    it('um administrador rebaixado perde a permissão no pedido seguinte', async () => {
      await changeRole.execute({ organizationId: orgId, userId: 'ana', memberId: 'bia', role: 'ADMIN' });
      await changeRole.execute({ organizationId: orgId, userId: 'bia', memberId: 'ana', role: 'VIEWER' });
      await expect(rename.execute({ organizationId: orgId, userId: 'ana', name: 'Outro' })).rejects.toBeInstanceOf(
        OrganizationManageForbiddenError
      );
    });
  });
});
