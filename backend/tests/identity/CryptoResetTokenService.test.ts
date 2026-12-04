import { describe, expect, it } from 'vitest';
import { CryptoResetTokenService } from '../../src/modules/identity/infra/CryptoResetTokenService';

describe('CryptoResetTokenService', () => {
  const service = new CryptoResetTokenService();

  it('gera tokens de 256 bits em base64url, diferentes a cada chamada', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => service.generate().token));
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('devolve o SHA-256 do token em hexadecimal, sempre o mesmo para o mesmo token', () => {
    const { token, tokenHash } = service.generate();
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(service.hash(token)).toBe(tokenHash);
    expect(tokenHash).not.toContain(token);
    // Vetor conhecido: SHA-256("abc")
    expect(service.hash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
