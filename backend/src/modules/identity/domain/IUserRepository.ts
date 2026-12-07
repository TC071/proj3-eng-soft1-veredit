import { Organization } from './Organization';
import { User } from './User';

/**
 * Interface de repositório de usuários (Schema: identidade).
 * Aplicação dos princípios:
 * - D (Dependency Inversion): Casos de uso dependem desta abstração.
 * - I (Interface Segregation): Contrato exclusivo de persistência de identidade.
 */
export interface IUserRepository {
  /** CPF só com os dígitos (normalizeCpf). */
  findByCpf(cpf: string): Promise<User | null>;
  /**
   * E-01: grava o usuário, a organização pessoal dele e a membership de administrador numa
   * transação só. Se qualquer parte falhar, nada fica gravado.
   */
  saveWithPersonalOrganization(user: User, organization: Organization): Promise<void>;
  findById(id: string): Promise<User | null>;
  /** Vários usuários numa consulta só (nomes no extrato de créditos). Ids sem usuário ficam de fora. */
  findByIds(ids: string[]): Promise<User[]>;
  /**
   * Busca pelo e-mail sem diferenciar maiúsculas e minúsculas, usada no cadastro, no login e
   * no pedido de redefinição (S13, D49): "Fulano@..." e "fulano@..." são a mesma conta.
   * O índice único em LOWER(email) impede duas contas assim; contas antigas gravadas com
   * maiúsculas continuam sendo encontradas.
   */
  findByEmailIgnoringCase(email: string): Promise<User | null>;
  /**
   * REQ 02: grava o novo hash da senha e, no mesmo comando, sobe a versão das sessões (D57):
   * todo token emitido antes deixa de valer. Atualiza updated_at.
   */
  updatePassword(userId: string, passwordHash: string): Promise<void>;
}

