import { afterEach, describe, expect, it, vi } from 'vitest';

/** Carrega config/env.ts do zero com as variáveis dadas (o módulo lê o ambiente ao ser importado). */
async function loadEnv(vars: Record<string, string | undefined>) {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('JWT_SECRET', 'a'.repeat(64));
  vi.stubEnv('SMTP_HOST', 'mailpit');
  vi.stubEnv('FRONTEND_URL', 'https://veridit.exemplo.com.br');
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value as string);
  return (await import('../../src/config/env')).env;
}

describe('config/env (recuperação de senha)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('FRONTEND_URL: remove a barra final', async () => {
    expect((await loadEnv({ FRONTEND_URL: 'https://veridit.exemplo.com.br/' })).frontendUrl).toBe(
      'https://veridit.exemplo.com.br'
    );
  });

  it.each([
    ['vazio em produção', '', 'FRONTEND_URL não definido'],
    ['com outro protocolo', 'ftp://veridit.exemplo.com.br', 'deve começar com http:// ou https://'],
    ['com "?"', 'https://veridit.exemplo.com.br/?a=1', 'sem "?", "#" nem usuário e senha'],
    ['com "#"', 'https://veridit.exemplo.com.br/#/', 'sem "?", "#" nem usuário e senha'],
    ['com usuário e senha', 'https://admin:segredo@veridit.exemplo.com.br', 'sem "?", "#" nem usuário e senha'],
  ])('FRONTEND_URL %s: o backend não sobe', async (_caso, value, mensagem) => {
    await expect(loadEnv({ FRONTEND_URL: value })).rejects.toThrow(mensagem);
  });

  it('PASSWORD_RESET_TTL_MINUTES: padrão 30 e máximo de 24 h', async () => {
    expect((await loadEnv({})).passwordResetTtlMinutes).toBe(30);
    expect((await loadEnv({ PASSWORD_RESET_TTL_MINUTES: '1440' })).passwordResetTtlMinutes).toBe(1440);
    await expect(loadEnv({ PASSWORD_RESET_TTL_MINUTES: '3000000000' })).rejects.toThrow('no máximo 1440');
  });

  it('TRUST_PROXY: desligado por padrão, aceita o número de proxies e recusa "true"', async () => {
    expect((await loadEnv({})).trustProxy).toBe(false);
    expect((await loadEnv({ TRUST_PROXY: '1' })).trustProxy).toBe(1);
    await expect(loadEnv({ TRUST_PROXY: 'true' })).rejects.toThrow('TRUST_PROXY deve ser o número de proxies');
  });
});
