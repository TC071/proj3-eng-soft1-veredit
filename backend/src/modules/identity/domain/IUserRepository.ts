import { User } from './User';

/**
 * Interface de repositório de usuários (Schema: identidade).
 * Aplicação dos princípios:
 * - D (Dependency Inversion): Casos de uso dependem desta abstração.
 * - I (Interface Segregation): Contrato exclusivo de persistência de identidade.
 */
export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findByCpf(cpf: string): Promise<User | null>;
  save(user: User): Promise<void>;
  findById(id: string): Promise<User | null>;
  /**
   * REQ 02 (S13): busca sem diferenciar maiúsculas e minúsculas, para quem cadastrou
   * "Fulano@..." e digita "fulano@..." ao pedir a redefinição. Se houver mais de uma conta
   * que só difere por maiúsculas, prefere a grafia exata e, depois, a conta mais antiga.
   */
  findByEmailIgnoringCase(email: string): Promise<User | null>;
  /** REQ 02: grava o novo hash da senha e atualiza updated_at. */
  updatePassword(userId: string, passwordHash: string): Promise<void>;
}

