import { describe, expect, it, vi } from 'vitest';
import { DeferredRemoteSessionCloser } from '../src/services/remoteSession';

/** D117: fechamento da sessão remota quando o painel sai (sem derrubar a remontagem do StrictMode). */

function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 0;
  return {
    pending,
    setTimeout: (fn: () => void) => (pending.set(++next, fn), next),
    clearTimeout: (handle: unknown) => pending.delete(handle as number),
    runAll() {
      const fns = [...pending.values()];
      pending.clear();
      fns.forEach((fn) => fn());
    },
  };
}

describe('DeferredRemoteSessionCloser (D117)', () => {
  it('desmontou e não voltou: fecha a sessão depois do atraso', () => {
    const close = vi.fn();
    const timers = manualTimers();
    const closer = new DeferredRemoteSessionCloser(close, 400, timers);
    closer.schedule();
    expect(close).not.toHaveBeenCalled();
    timers.runAll();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('desmonta e monta de novo (StrictMode, ou outro registro): não fecha', () => {
    const close = vi.fn();
    const timers = manualTimers();
    const closer = new DeferredRemoteSessionCloser(close, 400, timers);
    closer.schedule();
    expect(closer.cancel()).toBe(true);
    timers.runAll();
    expect(close).not.toHaveBeenCalled();
    expect(closer.cancel()).toBe(false);
  });

  it('flush fecha na hora o que estava pendente (uma vez só)', () => {
    const close = vi.fn();
    const timers = manualTimers();
    const closer = new DeferredRemoteSessionCloser(close, 400, timers);
    closer.schedule();
    closer.flush();
    closer.flush();
    timers.runAll();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('createSharedOpener (D117)', async () => {
  const { createSharedOpener } = await import('../src/services/remoteSession');

  it('pedidos simultâneos do mesmo registro viram um só; depois de terminar, abre de novo', async () => {
    let resolve!: (v: any) => void;
    const open = vi.fn(() => new Promise<any>((r) => (resolve = r)));
    const shared = createSharedOpener(open);
    const a = shared('reg-1');
    const b = shared('reg-1');
    expect(open).toHaveBeenCalledTimes(1);
    resolve({ sessionId: 's1' });
    expect(await a).toEqual({ sessionId: 's1' });
    expect(await b).toEqual({ sessionId: 's1' });
    open.mockImplementationOnce(async () => ({ sessionId: 's2' }));
    expect(await shared('reg-1')).toEqual({ sessionId: 's2' });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('falha também é compartilhada e libera o próximo pedido', async () => {
    const open = vi.fn(async () => {
      throw new Error('limite');
    });
    const shared = createSharedOpener(open);
    await expect(Promise.all([shared('r'), shared('r')])).rejects.toThrow('limite');
    expect(open).toHaveBeenCalledTimes(1);
    await expect(shared('r')).rejects.toThrow('limite');
    expect(open).toHaveBeenCalledTimes(2);
  });
});
