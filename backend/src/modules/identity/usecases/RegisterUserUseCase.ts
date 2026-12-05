import { v4 as uuidv4 } from 'uuid';
import { AccountType, User } from '../domain/User';
import { isValidCpf, normalizeCpf } from '../domain/Cpf';
import { Organization } from '../domain/Organization';
import { IUserRepository } from '../domain/IUserRepository';
import { IPasswordHasher } from '../domain/IPasswordHasher';

export interface RegisterUserDTO {
  name: string;
  email: string;
  password: string;
  accountType: AccountType;
  cpf: string;
  oab?: string;
}

/**
 * REQ 01: Cadastrar Usuário
 * E-01: o cadastro também cria a organização pessoal do usuário, da qual ele é o administrador,
 * na mesma transação (D63). A carteira dessa organização é criada pelo módulo de créditos
 * quando for usada pela primeira vez (E-06): este serviço não escreve no esquema creditos (ADR 4).
 * Princípio SOLID:
 * - S (Single Responsibility): Responsável exclusivamente pelas regras de negócio de cadastro.
 * - D (Dependency Inversion): Depende das abstrações IUserRepository e IPasswordHasher via construtor.
 */
export class RegisterUserUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordHasher: IPasswordHasher
  ) {}

  public async execute(dto: RegisterUserDTO): Promise<User> {
    // D49: o e-mail é gravado em minúsculas e comparado sem diferenciar maiúsculas
    const email = dto.email.trim().toLowerCase();
    const emailExists = await this.userRepository.findByEmailIgnoringCase(email);
    if (emailExists) {
      throw new Error('E-mail já cadastrado no sistema.');
    }

    // D62: CPF guardado só com os dígitos, para que o mesmo CPF não entre duas vezes com outra pontuação
    const cpf = normalizeCpf(dto.cpf);
    if (!isValidCpf(cpf)) {
      throw new Error('CPF inválido.');
    }
    const cpfExists = await this.userRepository.findByCpf(cpf);
    if (cpfExists) {
      throw new Error('CPF já cadastrado no sistema.');
    }

    if (dto.accountType === 'lawyer' && !dto.oab) {
      throw new Error('Número de OAB é obrigatório para cadastro de advogado.');
    }

    const passwordHash = await this.passwordHasher.hash(dto.password);

    const newUser = new User({
      id: uuidv4(),
      name: dto.name,
      email,
      passwordHash,
      accountType: dto.accountType,
      cpf,
      oab: dto.accountType === 'lawyer' ? dto.oab : undefined,
    });

    const personalOrganization: Organization = {
      id: uuidv4(),
      name: newUser.name,
      personal: true,
      createdBy: newUser.id,
    };

    await this.userRepository.saveWithPersonalOrganization(newUser, personalOrganization);
    return newUser;
  }
}

