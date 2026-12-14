import { describe, expect, it } from 'vitest';
import { InMemoryRemoteSessionRegistry } from '../../../src/modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { OpenRemoteSessionUseCase } from '../../../src/modules/records/usecases/remote/OpenRemoteSessionUseCase';
import { RelayRemoteInputUseCase } from '../../../src/modules/records/usecases/remote/RelayRemoteInputUseCase';
import { ExpireRemoteSessionsUseCase } from '../../../src/modules/records/usecases/remote/ExpireRemoteSessionsUseCase';
import { TargetUrlNotAllowedError } from '../../../src/modules/records/domain/TargetUrlNotAllowedError';
import { RemoteSessionNotFoundError } from '../../../src/modules/records/domain/remote/RemoteSessionErrors';
import { FakeClock, fakeSession } from './fakes';

const policy = {
  assertAllowed: async (url: string) => {
    if (url.includes('127.0.0.1')) throw new TargetUrlNotAllowedError('interno');
  },
  isBlockedAddress: () => false,
};

describe('casos de uso do navegador remoto (spike D01)', () => {
  it('abre uma vez e reaproveita a sessão do mesmo usuário', async () => {
    const registry = new InMemoryRemoteSessionRegistry();
    let launches = 0;
    const open = new OpenRemoteSessionUseCase(registry, { launch: async () => (launches++, fakeSession()) }, policy);
    const first = await open.execute({ ownerId: 'u1' });
    const second = await open.execute({ ownerId: 'u1' });
    expect(launches).toBe(1);
    expect(second.sessionId).toBe(first.sessionId);
    expect(second.reused).toBe(true);
  });

  it('libera a vaga se o navegador não abre', async () => {
    const registry = new InMemoryRemoteSessionRegistry({ maxSessions: 1, idleTimeoutMs: 1, maxLifetimeMs: 1 });
    const failing = new OpenRemoteSessionUseCase(registry, { launch: async () => { throw new Error('sem chrome'); } }, policy);
    await expect(failing.execute({ ownerId: 'u1' })).rejects.toThrow('sem chrome');
    const ok = new OpenRemoteSessionUseCase(registry, { launch: async () => fakeSession() }, policy);
    await expect(ok.execute({ ownerId: 'u2' })).resolves.toMatchObject({ reused: false });
  });

  it('recusa endereço interno antes de abrir o navegador', async () => {
    const registry = new InMemoryRemoteSessionRegistry();
    let launches = 0;
    const open = new OpenRemoteSessionUseCase(registry, { launch: async () => (launches++, fakeSession()) }, policy);
    await expect(open.execute({ ownerId: 'u1', initialUrl: 'http://127.0.0.1/' })).rejects.toBeInstanceOf(TargetUrlNotAllowedError);
    expect(launches).toBe(0);
  });

  it('confere a navegação pela política e aceita data: e about:blank', async () => {
    const registry = new InMemoryRemoteSessionRegistry();
    const session = fakeSession();
    registry.activate(registry.reserve('u1'), session);
    const relay = new RelayRemoteInputUseCase(registry, policy);
    await expect(relay.execute({ ownerId: 'u1', event: { type: 'navigate', url: 'http://127.0.0.1:5432' } })).rejects.toBeInstanceOf(
      TargetUrlNotAllowedError
    );
    await relay.execute({ ownerId: 'u1', event: { type: 'navigate', url: 'data:text/html,oi' } });
    await relay.execute({ ownerId: 'u1', event: { type: 'text', text: 'ção' } });
    expect(session.dispatched).toHaveLength(2);
  });

  it('só repassa para a sessão do próprio usuário', async () => {
    const registry = new InMemoryRemoteSessionRegistry();
    registry.activate(registry.reserve('u1'), fakeSession());
    const relay = new RelayRemoteInputUseCase(registry, policy);
    await expect(relay.execute({ ownerId: 'u2', event: { type: 'back' } })).rejects.toBeInstanceOf(RemoteSessionNotFoundError);
  });

  it('fecha as sessões vencidas', async () => {
    const clock = new FakeClock();
    const registry = new InMemoryRemoteSessionRegistry(undefined, clock);
    const session = fakeSession();
    registry.activate(registry.reserve('u1'), session);
    clock.advance(5 * 60_000);
    expect(await new ExpireRemoteSessionsUseCase(registry).execute()).toBe(1);
    expect(session.closedWith).toBe('tempo limite');
  });
});
