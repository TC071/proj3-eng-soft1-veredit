/**
 * D107: muda o nome de uma organização (N1).
 *
 * Princípio I: interface pequena, só para quem renomeia. O IOrganizationRepository já é usado
 * por muitos clientes (login, sessão, membros, registros); pôr o método lá obrigaria todos os
 * dublês e implementações a conhecê-lo. O PostgresOrganizationRepository implementa as duas.
 * Princípio D: o RenameOrganizationUseCase depende só desta interface e da de leitura.
 */
export interface IOrganizationRenamer {
  /**
   * Grava o nome novo (já validado). actingAdminId: quem pediu, conferido de novo com a permissão
   * `organizations:manage` na MESMA transação da alteração (D66), como nas alterações de membros.
   *
   * @throws OrganizationNotFoundError quem pediu não é mais membro, ou a organização não existe
   * @throws OrganizationManageForbiddenError quem pediu não tem mais a permissão
   * @throws PersonalOrganizationRenameError a organização é pessoal
   */
  rename(organizationId: string, name: string, actingAdminId: string): Promise<void>;
}
