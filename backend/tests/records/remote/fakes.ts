import { RemoteBrowserSession } from '../../../src/modules/records/domain/remote/IRemoteBrowserLauncher';
import { RemoteScreenNotice } from '../../../src/modules/records/domain/remote/IRemoteScreen';
import { RemoteRecording } from '../../../src/modules/records/domain/remote/RemoteTypes';
import { RemoteRecordingStateError } from '../../../src/modules/records/domain/remote/RemoteSessionErrors';

/** WebM mínimo: assinatura EBML + bytes. */
export const FAKE_WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('video-remoto'.repeat(100))]);

export type FakeSession = RemoteBrowserSession & {
  closedWith?: string;
  dispatched: unknown[];
  notices: RemoteScreenNotice[];
  discarded: number;
  failStart?: boolean;
  failStop?: boolean;
  video: Buffer;
};

/** Dublê de sessão em memória (L: troca a sessão Puppeteer nos testes). */
export function fakeSession(url = 'https://exemplo.com/'): FakeSession {
  let closed = false;
  let recording = false;
  const s: any = {
    viewport: { width: 1280, height: 720 },
    dispatched: [] as unknown[],
    notices: [] as RemoteScreenNotice[],
    discarded: 0,
    video: FAKE_WEBM,
    onFrame: () => () => {},
    onNotice: () => () => {},
    dispatch: async (event: unknown) => {
      s.dispatched.push(event);
    },
    currentUrl: () => url,
    isRecording: () => recording,
    startRecording: async () => {
      if (s.failStart) throw new Error('ffmpeg não encontrado');
      if (recording) throw new RemoteRecordingStateError('já gravando');
      recording = true;
    },
    stopRecording: async (): Promise<RemoteRecording> => {
      if (!recording) throw new RemoteRecordingStateError('Nenhuma gravação em andamento.');
      recording = false;
      if (s.failStop) throw new Error('ffmpeg terminou com código 1');
      return {
        video: s.video,
        mimeType: 'video/webm',
        startedAtUtc: '2026-12-15T12:00:00.000Z',
        stoppedAtUtc: '2026-12-15T12:00:30.000Z',
        durationMs: 30_000,
        reachedMaxDuration: false,
        visitedUrls: [
          { url: 'https://exemplo.com/', atUtc: '2026-12-15T11:59:50.000Z' },
          { url: 'https://exemplo.com/pagina', atUtc: '2026-12-15T12:00:10.000Z' },
        ],
        initialResponse: {
          url: 'https://exemplo.com/',
          httpStatus: 200,
          httpStatusText: 'OK',
          responseHeaders: { 'content-type': 'text/html', server: 'exemplo' },
          serverIp: '93.184.216.34',
        },
        userAgent: 'Mozilla/5.0 HeadlessChrome/127',
        viewport: { width: 1280, height: 720 },
        framesWritten: 300,
        framesReceived: 120,
      };
    },
    discardRecording: async () => {
      if (recording) s.discarded++;
      recording = false;
    },
    close: async (reason: string) => {
      closed = true;
      recording = false;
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
