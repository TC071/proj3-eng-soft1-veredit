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

describe('config/env (compra de créditos, R4)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('padrões do PIX simulado e da validade da compra', async () => {
    const { credits } = await loadEnv({});
    expect(credits).toMatchObject({
      pixReceiverKey: 'gabrielmarcosgmms@outlook.com',
      pixReceiverName: 'VERIDIT',
      pixReceiverCity: 'SALVADOR',
      purchaseExpirationMinutes: 30,
    });
  });

  it('P3: concessão manual desligada por padrão em produção e ligada fora dela', async () => {
    expect((await loadEnv({})).credits.manualGrantEnabled).toBe(false);
    expect((await loadEnv({ NODE_ENV: 'development' })).credits.manualGrantEnabled).toBe(true);
    expect((await loadEnv({ NODE_ENV: 'production', CREDITS_MANUAL_GRANT_ENABLED: 'true' })).credits.manualGrantEnabled).toBe(true);
    expect((await loadEnv({ NODE_ENV: 'development', CREDITS_MANUAL_GRANT_ENABLED: 'false' })).credits.manualGrantEnabled).toBe(false);
    await expect(loadEnv({ CREDITS_MANUAL_GRANT_ENABLED: 'talvez' })).rejects.toThrow('"true" ou "false"');
  });

  it('nome (25) e cidade (15) do recebedor têm o limite do BR Code', async () => {
    await expect(loadEnv({ PIX_RECEIVER_NAME: 'x'.repeat(26) })).rejects.toThrow('no máximo 25');
    await expect(loadEnv({ PIX_RECEIVER_NAME: '', PIX_RECEIVER_CITY: 'x'.repeat(16) })).rejects.toThrow('no máximo 15');
    await expect(loadEnv({ PIX_RECEIVER_CITY: '', PURCHASE_EXPIRATION_MINUTES: '0' })).rejects.toThrow('inteiro positivo');
  });
});
