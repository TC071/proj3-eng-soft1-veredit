import { describe, expect, it } from 'vitest';
import { InMemoryRemoteSessionRegistry } from '../../../src/modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { RemoteSessionAlreadyOpenError, RemoteSessionLimitError } from '../../../src/modules/records/domain/remote/RemoteSessionErrors';
import { FakeClock, fakeSession } from './fakes';

const ctx = { recordId: 'reg-1', organizationId: 'org-1' };
const limits = { maxSessions: 2, idleTimeoutMs: 5 * 60_000, maxLifetimeMs: 15 * 60_000 };

function setup() {
  const clock = new FakeClock();
  let n = 0;
  const registry = new InMemoryRemoteSessionRegistry(limits, clock, () => `s${++n}`);
  return { clock, registry };
}

describe('InMemoryRemoteSessionRegistry (D117)', () => {
  it('reserva, ativa e encontra a sessão pelo dono', () => {
    const { registry } = setup();
    const id = registry.reserve('u1', ctx);
    const entry = registry.activate(id, fakeSession());
    expect(registry.findByOwner('u1')).toBe(entry);
    expect(entry).toMatchObject({ recordId: 'reg-1', organizationId: 'org-1', ownerId: 'u1' });
    expect(registry.list()).toEqual([entry]);
    expect(registry.findByOwner('u2')).toBeUndefined();
    expect(registry.size()).toBe(1);
  });

  it('conta as reservas no limite, antes de o navegador abrir', () => {
    const { registry } = setup();
    registry.reserve('u1', ctx);
    registry.reserve('u2', ctx);
    expect(() => registry.reserve('u3', ctx)).toThrow(RemoteSessionLimitError);
  });

  it('libera a vaga quando a abertura falha', () => {
    const { registry } = setup();
    const id = registry.reserve('u1', ctx);
    registry.reserve('u2', ctx);
    registry.release(id);
    expect(() => registry.reserve('u3', ctx)).not.toThrow();
  });

  it('não deixa o mesmo usuário reservar duas vezes', () => {
    const { registry } = setup();
    registry.reserve('u1', ctx);
    expect(() => registry.reserve('u1', ctx)).toThrow(RemoteSessionAlreadyOpenError);
    const { registry: r2 } = setup();
    r2.activate(r2.reserve('u1', ctx), fakeSession());
    expect(() => r2.reserve('u1', ctx)).toThrow(RemoteSessionAlreadyOpenError);
  });

  it('expira por inatividade de 5 min, e o touch adia', () => {
    const { registry, clock } = setup();
    const a = registry.activate(registry.reserve('u1', ctx), fakeSession());
    registry.activate(registry.reserve('u2', ctx), fakeSession());
    clock.advance(4 * 60_000);
    registry.touch(a.id);
    clock.advance(60_000);
    const expired = registry.takeExpired();
    expect(expired.map((e) => e.ownerId)).toEqual(['u2']);
    expect(registry.findByOwner('u2')).toBeUndefined();
    expect(registry.findByOwner('u1')).toBe(a);
  });

  it('expira pelo tempo total de 15 min mesmo com uso', () => {
    const { registry, clock } = setup();
    const a = registry.activate(registry.reserve('u1', ctx), fakeSession());
    for (let i = 0; i < 15; i++) {
      clock.advance(60_000);
      if (i < 14) {
        registry.touch(a.id);
        expect(registry.takeExpired()).toEqual([]);
      }
    }
    expect(registry.takeExpired().map((e) => e.id)).toEqual([a.id]);
  });

  it('tira do registro a sessão que fechou sozinha', async () => {
    const { registry } = setup();
    const session = fakeSession();
    registry.activate(registry.reserve('u1', ctx), session);
    await session.close('caiu');
    expect(registry.takeExpired()).toHaveLength(1);
    expect(registry.size()).toBe(0);
  });

  it('takeAll esvazia o registro', () => {
    const { registry } = setup();
    registry.activate(registry.reserve('u1', ctx), fakeSession());
    registry.activate(registry.reserve('u2', ctx), fakeSession());
    expect(registry.takeAll()).toHaveLength(2);
    expect(registry.size()).toBe(0);
  });
});
