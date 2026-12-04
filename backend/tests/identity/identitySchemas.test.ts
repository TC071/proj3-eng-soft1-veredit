import { describe, expect, it } from 'vitest';
import {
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
  role: 'common',
  cpf: '123.456.789-09',
};

describe('registerSchema', () => {
  it('aceita um cadastro válido de usuário comum', () => {
    expect(registerSchema.safeParse(cadastroValido).success).toBe(true);
  });

  it('exige a OAB no cadastro de advogado', () => {
    const resultado = registerSchema.safeParse({ ...cadastroValido, role: 'lawyer' });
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
