import { describe, expect, it } from 'vitest';
import {
  addMemberSchema,
  changeMemberRoleSchema,
  createOrganizationSchema,
  renameOrganizationSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../../src/modules/identity/infra/identitySchemas';

const SENHA_LONGA =
  'A senha é longa demais: use no máximo 72 caracteres sem acento (letras acentuadas e emojis contam como mais de um).';

const cadastroValido = {
  name: 'Maria Souza',
  email: 'maria@exemplo.com.br',
  password: 'senha-segura',
  accountType: 'common',
  cpf: '529.982.247-25',
};

describe('registerSchema', () => {
  it('aceita um cadastro válido de usuário comum', () => {
    expect(registerSchema.safeParse(cadastroValido).success).toBe(true);
  });

  it('exige a OAB no cadastro de advogado', () => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, accountType: 'lawyer' });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({
      path: ['oab'],
      message: 'Número de OAB é obrigatório para cadastro de advogado.',
    });
  });

  it.each([
    ['curta (7 caracteres)', 'a'.repeat(7), 'A senha deve ter pelo menos 8 caracteres.'],
    ['longa (73 caracteres)', 'a'.repeat(73), SENHA_LONGA],
    ['de 37 caracteres acentuados (74 bytes, D43)', 'ç'.repeat(37), SENHA_LONGA],
  ])('recusa senha %s', (_caso, password, mensagem) => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, password });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0].message).toBe(mensagem);
  });

  it('aceita senha de exatamente 72 bytes, mesmo acentuada (D43)', () => {
    expect(registerSchema.safeParse({ ...cadastroValido, password: 'ç'.repeat(36) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...cadastroValido, password: 'a'.repeat(72) }).success).toBe(true);
  });

  it('recusa e-mail inválido', () => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, email: 'maria' });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0].message).toBe('Informe um e-mail válido.');
  });

  it('guarda o CPF só com os dígitos, com ou sem pontuação (D62)', () => {
    for (const cpf of ['529.982.247-25', '52998224725']) {
      const resultado = registerSchema.safeParse({ ...cadastroValido, cpf });
      expect(resultado.success && resultado.data.cpf).toBe('52998224725');
    }
  });

  it.each([
    ['com dígito verificador errado', '529.982.247-26'],
    ['com todos os dígitos iguais', '111.111.111-11'],
  ])('recusa CPF %s (D62)', (_caso, cpf) => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, cpf });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({ path: ['cpf'], message: 'CPF inválido: confira os dígitos.' });
  });

  it('aceita a OAB como NÚMERO/UF e guarda a UF em maiúsculas (D62)', () => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, accountType: 'lawyer', oab: ' 123456/ba ' });
    expect(resultado.success && resultado.data.oab).toBe('123456/BA');
  });

  it.each(['123456', '1234567/BA', 'ABC/BA', '123/BAH'])('recusa a OAB "%s" fora do formato NÚMERO/UF (D62)', (oab) => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, accountType: 'lawyer', oab });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({ path: ['oab'] });
  });

  it('recusa tipo de conta desconhecido', () => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, accountType: 'admin' });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues[0]).toMatchObject({ path: ['accountType'] });
  });
});

describe('loginSchema', () => {
  it('exige e-mail e senha', () => {
    const resultado = loginSchema.safeParse({ email: ' ', password: '' });
    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues.map((issue) => issue.path[0])).toEqual(['email', 'password']);
  });
});

describe('forgotPasswordSchema', () => {
  it('aceita e normaliza o e-mail', () => {
    expect(forgotPasswordSchema.parse({ email: '  maria@exemplo.com.br ' })).toEqual({ email: 'maria@exemplo.com.br' });
  });

  it('recusa e-mail inválido', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'maria' }).error?.issues[0].message).toBe('Informe um e-mail válido.');
  });
});

describe('resetPasswordSchema', () => {
  it('usa a mesma regra de senha do cadastro (S11)', () => {
    const curta = resetPasswordSchema.safeParse({ token: 'abc', password: 'a'.repeat(7) });
    const longa = resetPasswordSchema.safeParse({ token: 'abc', password: 'a'.repeat(73) });
    expect(curta.error?.issues[0].message).toBe('A senha deve ter pelo menos 8 caracteres.');
    expect(longa.error?.issues[0].message).toBe(SENHA_LONGA);
  });

  it('exige o token', () => {
    const resultado = resetPasswordSchema.safeParse({ token: '  ', password: 'senha-segura' });
    expect(resultado.error?.issues[0].message).toBe('O link de redefinição está incompleto.');
  });
});

describe('esquemas de organizações e membros (E-02)', () => {
  it('nome da organização: obrigatório, sem espaços nas pontas, até 255 caracteres', () => {
    expect(createOrganizationSchema.parse({ name: '  Escritório  ' })).toEqual({ name: 'Escritório' });
    expect(createOrganizationSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(createOrganizationSchema.safeParse({ name: 'a'.repeat(256) }).success).toBe(false);
  });

  it('renomear organização: as mesmas regras do nome da criação (D107)', () => {
    expect(renameOrganizationSchema.parse({ name: '  Escritório Central  ' })).toEqual({ name: 'Escritório Central' });
    expect(renameOrganizationSchema.parse({ name: 'a'.repeat(255) }).name).toHaveLength(255);
    for (const name of ['', '   ', 'a'.repeat(256), 42, undefined]) {
      expect(renameOrganizationSchema.safeParse({ name }).success).toBe(false);
    }
    expect(renameOrganizationSchema.safeParse({ name: 'Ok', personal: false }).success).toBe(false);
  });

  it('adicionar membro: e-mail válido e papel registrador por padrão (D67)', () => {
    expect(addMemberSchema.parse({ email: ' bia@exemplo.com ' })).toEqual({ email: 'bia@exemplo.com', role: 'RECORDER' });
    expect(addMemberSchema.safeParse({ email: 'bia' }).success).toBe(false);
    expect(addMemberSchema.safeParse({ email: 'bia@exemplo.com', role: 'OWNER' }).success).toBe(false);
  });

  it('mudar papel: só os três papéis, e nenhum campo a mais', () => {
    expect(changeMemberRoleSchema.parse({ role: 'VIEWER' })).toEqual({ role: 'VIEWER' });
    expect(changeMemberRoleSchema.safeParse({}).success).toBe(false);
    expect(changeMemberRoleSchema.safeParse({ role: 'ADMIN', userId: 'x' }).success).toBe(false);
  });
});
