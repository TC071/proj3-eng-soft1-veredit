/**
 * E-08 (ADR 4, ISP/DIP): consulta de vínculo organizacional e nomes de usuários feita pelos
 * casos de uso de compartilhamento, sem acessar o schema `identidade` diretamente.
 */
export interface IOrganizationDirectory {
  isPersonalOrganization(organizationId: string): Promise<boolean>;
  isOrganizationMember(organizationId: string, userId: string): Promise<boolean>;
  findUserNames(userIds: string[]): Promise<Map<string, string>>;
}
