import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'a'.repeat(64);

async function loadService() {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('JWT_SECRET', SECRET);
  vi.stubEnv('SMTP_HOST', 'mailpit');
  vi.stubEnv('FRONTEND_URL', 'https://veridit.exemplo.com.br');
  const { JwtTokenService } = await import('../../src/modules/identity/infra/JwtTokenService');
  return new JwtTokenService();
}

describe('JwtTokenService (E-10)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('cada token tem um jti próprio e a expiração', async () => {
    const service = await loadService();
    const payload = { userId: 'user-1', email: 'maria@exemplo.com.br', accountType: 'common', sessionVersion: 3, organizationId: 'org-1' };
    const a = service.verifyToken(service.generateToken(payload))!;
    const b = service.verifyToken(service.generateToken(payload))!;

    expect(a).toMatchObject(payload);
    expect(a.jti).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.jti).not.toBe(b.jti);
    expect(a.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(a.sessionVersion).toBe(3);
  });

  it('recusa um token sem jti (emitido antes do E-10), mesmo com assinatura válida', async () => {
    const service = await loadService();
    const old = jwt.sign({ userId: 'user-1', email: 'x@exemplo.com', accountType: 'common' }, SECRET, { expiresIn: '15m' });
    expect(service.verifyToken(old)).toBeNull();
  });

  it('recusa um token sem a versão das sessões (emitido antes da D57)', async () => {
    const service = await loadService();
    const old = jwt.sign({ userId: 'user-1', email: 'x@exemplo.com', accountType: 'common' }, SECRET, { expiresIn: '15m', jwtid: 'abc' });
    expect(service.verifyToken(old)).toBeNull();
  });

  it('recusa um token sem a organização ativa (emitido antes do E-03, D71)', async () => {
    const service = await loadService();
    const old = jwt.sign({ userId: 'user-1', email: 'x@exemplo.com', accountType: 'common', sv: 0 }, SECRET, {
      expiresIn: '15m',
      jwtid: 'abc',
    });
    expect(service.verifyToken(old)).toBeNull();
  });

  it('o papel na organização não vai no token (D71)', async () => {
    const service = await loadService();
    const token = service.generateToken({ userId: 'u', email: 'x@exemplo.com', accountType: 'common', sessionVersion: 0, organizationId: 'org-1' });
    const claims = jwt.decode(token) as Record<string, unknown>;
    expect(claims.org).toBe('org-1');
    expect(Object.keys(claims)).not.toContain('role');
    expect(Object.keys(claims)).not.toContain('organizationRole');
  });

  it('com expiração fixa (troca de organização), o token vence junto com o anterior (D73)', async () => {
    const service = await loadService();
    const expiresAt = new Date(Math.floor(Date.now() / 1000 + 300) * 1000);
    const token = service.generateToken(
      { userId: 'u', email: 'x@exemplo.com', accountType: 'common', sessionVersion: 0, organizationId: 'org-1' },
      { expiresAt }
    );
    expect(service.verifyToken(token)?.expiresAt).toEqual(expiresAt);
  });
});
