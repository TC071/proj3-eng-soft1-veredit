import { RemoteBrowserSession } from '../../../src/modules/records/domain/remote/IRemoteBrowserLauncher';

/** Dublê de sessão em memória (L: troca a sessão Puppeteer nos testes). */
export function fakeSession(): RemoteBrowserSession & { closedWith?: string; dispatched: unknown[] } {
  let closed = false;
  const s: any = {
    viewport: { width: 1280, height: 720 },
    dispatched: [] as unknown[],
    onFrame: () => () => {},
    onNotice: () => () => {},
    dispatch: async (event: unknown) => {
      s.dispatched.push(event);
    },
    currentUrl: () => 'about:blank',
    isRecording: () => false,
    startRecording: async () => {},
    stopRecording: async () => {
      throw new Error('não usado');
    },
    close: async (reason: string) => {
      closed = true;
      s.closedWith = reason;
    },
    isClosed: () => closed,
  };
  return s;
}

export class FakeClock {
  constructor(public now = 1_000_000) {}
  nowMs() {
    return this.now;
  }
  advance(ms: number) {
    this.now += ms;
  }
}
