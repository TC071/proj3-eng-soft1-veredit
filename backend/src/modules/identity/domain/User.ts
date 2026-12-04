export type UserRole = 'lawyer' | 'common';

export interface UserProps {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  cpf: string;
  oab?: string;
  /** D57: sobe a cada redefinição de senha; tokens com outra versão deixam de valer */
  sessionVersion?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export class User {
  public readonly id: string;
  public readonly name: string;
  public readonly email: string;
  public readonly passwordHash: string;
  public readonly role: UserRole;
  public readonly cpf: string;
  public readonly oab?: string;
  public readonly sessionVersion: number;
  public readonly createdAt: Date;
  public readonly updatedAt: Date;

  constructor(props: UserProps) {
    this.id = props.id;
    this.name = props.name;
    this.email = props.email;
    this.passwordHash = props.passwordHash;
    this.role = props.role;
    this.cpf = props.cpf;
    this.oab = props.oab;
    this.sessionVersion = props.sessionVersion ?? 0;
    this.createdAt = props.createdAt || new Date();
    this.updatedAt = props.updatedAt || new Date();
  }
}

