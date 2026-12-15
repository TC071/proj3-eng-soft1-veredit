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
