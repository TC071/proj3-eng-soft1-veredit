/**
 * E-02: erros da gestão de organizações e membros. O OrganizationsController traduz cada um
 * para o status HTTP indicado.
 */

/** 404. Organização inexistente, ou de que o usuário não é membro (não revela que existe). */
export class OrganizationNotFoundError extends Error {
  constructor() {
    super('Organização não encontrada.');
    this.name = 'OrganizationNotFoundError';
  }
}

/** 403. O usuário é membro, mas não administrador. */
export class NotOrganizationAdminError extends Error {
  constructor() {
    super('Só o administrador pode gerenciar os membros desta organização.');
    this.name = 'NotOrganizationAdminError';
  }
}

/**
 * 403. O usuário é membro, mas não pode editar a organização (`organizations:manage`, D107).
 * Estende NotOrganizationAdminError (princípio L): quem já trata a recusa de administrador
 * (o controller, com 403) trata esta também, só com a mensagem própria.
 */
export class OrganizationManageForbiddenError extends NotOrganizationAdminError {
  constructor() {
    super();
    this.message = 'Só o administrador pode editar esta organização.';
    this.name = 'OrganizationManageForbiddenError';
  }
}

/** 400. A organização pessoal tem o nome do usuário e não é renomeada (D63, D68, D107). */
export class PersonalOrganizationRenameError extends Error {
  constructor() {
    super('A organização pessoal tem o seu nome e não pode ser renomeada. Crie uma organização para trabalhar em equipe.');
    this.name = 'PersonalOrganizationRenameError';
  }
}

/** 404. O usuário indicado não é membro da organização. */
export class MemberNotFoundError extends Error {
  constructor() {
    super('Este usuário não é membro da organização.');
    this.name = 'MemberNotFoundError';
  }
}

/** 404. Nenhuma conta com o e-mail informado (D67). */
export class AccountNotFoundError extends Error {
  constructor() {
    super('Nenhuma conta com este e-mail. A pessoa precisa se cadastrar no Veridit antes.');
    this.name = 'AccountNotFoundError';
  }
}

/** 409. A pessoa já é membro. */
export class AlreadyMemberError extends Error {
  constructor() {
    super('Esta pessoa já é membro da organização.');
    this.name = 'AlreadyMemberError';
  }
}

/** 409. A organização pessoal não recebe membros nem muda papéis (D68). */
export class PersonalOrganizationError extends Error {
  constructor() {
    super('A organização pessoal é só sua. Crie uma organização para trabalhar em equipe.');
    this.name = 'PersonalOrganizationError';
  }
}

/** 409. Dois pedidos alteraram os mesmos membros ao mesmo tempo e o banco desfez um deles. */
export class ConcurrentMembershipChangeError extends Error {
  constructor() {
    super('Outra alteração nos membros aconteceu ao mesmo tempo. Confira a lista e tente de novo.');
    this.name = 'ConcurrentMembershipChangeError';
  }
}

/** 409. A organização ficaria sem administrador (D69). */
export class LastAdminError extends Error {
  constructor() {
    super('A organização precisa de pelo menos um administrador. Promova outro membro antes, ou remova os demais membros para poder sair.');
    this.name = 'LastAdminError';
  }
}

/** 500. Usuário sem organização pessoal: não deveria acontecer (o cadastro cria, D63). */
export class MissingPersonalOrganizationError extends Error {
  constructor(userId: string) {
    super(`Usuário ${userId} sem organização pessoal.`);
    this.name = 'MissingPersonalOrganizationError';
  }
}

/** 401. O token do pedido já foi usado numa troca de organização ou encerrado (D73). */
export class SessionEndedError extends Error {
  constructor() {
    super('Sessão encerrada. Entre novamente.');
    this.name = 'SessionEndedError';
  }
}
