import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_RECORDING_MESSAGE,
  MAX_RECORDING_MS,
  RecorderEnvironment,
  ScreenRecorder,
  UNSUPPORTED_BROWSER_MESSAGE,
  isRecordingSupported,
} from '../src/hooks/screenRecorder';

/** D104: dublês de getDisplayMedia, MediaStream e MediaRecorder (o Node não tem nenhum deles). */
class FakeTrack {
  onended: (() => void) | null = null;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeStream {
  readonly track = new FakeTrack();
  getVideoTracks() {
    return [this.track];
  }
  getTracks() {
    return [this.track];
  }
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static supported = new Set(['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']);
  /** Conteúdo entregue no próximo stop (vazio simula o MediaRecorder que falhou). */
  static nextData: Blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])]);
  static isTypeSupported(type: string) {
    return FakeMediaRecorder.supported.has(type);
  }

  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  timeslice?: number;

  constructor(readonly stream: FakeStream, readonly options: { mimeType: string }) {
    FakeMediaRecorder.instances.push(this);
  }

  start(timeslice?: number) {
    this.state = 'recording';
    this.timeslice = timeslice;
  }

  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.ondataavailable?.({ data: FakeMediaRecorder.nextData });
    this.onstop?.();
  }
}

function setup(overrides: Partial<RecorderEnvironment> = {}) {
  const stream = new FakeStream();
  const getDisplayMedia = vi.fn(async () => stream as unknown as MediaStream);
  const env: RecorderEnvironment = {
    mediaDevices: { getDisplayMedia },
    MediaRecorder: FakeMediaRecorder as unknown as RecorderEnvironment['MediaRecorder'],
    now: () => Date.now(),
    ...overrides,
  };
  return { recorder: new ScreenRecorder(env), stream, getDisplayMedia };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-13T12:00:00.000Z'));
  FakeMediaRecorder.instances = [];
  FakeMediaRecorder.supported = new Set(['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']);
  FakeMediaRecorder.nextData = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ScreenRecorder (useScreenRecorder, D103)', () => {
  it('grava: start → recording → stop → blob video/webm com duração e início da gravação', async () => {
    const { recorder, stream, getDisplayMedia } = setup();

    await recorder.start();
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false });
    expect(recorder.getSnapshot().state).toBe('recording');
    expect(recorder.getSnapshot().stream).toBe(stream);
    expect(recorder.getSnapshot().recordedAt?.toISOString()).toBe('2026-12-13T12:00:00.000Z');

    vi.advanceTimersByTime(30_000);
    expect(recorder.getSnapshot().durationMs).toBe(30_000);
    recorder.stop();

    const snap = recorder.getSnapshot();
    expect(snap.state).toBe('stopped');
    expect(snap.blob?.type).toBe('video/webm');
    expect(snap.blob?.size).toBe(7);
    expect(snap.mimeType).toBe('video/webm');
    expect(snap.durationMs).toBe(30_000);
    expect(snap.stream).toBeNull();
    expect(stream.track.stopped).toBe(true);
  });

  it('avisa os assinantes a cada mudança (o hook re-renderiza)', async () => {
    const { recorder } = setup();
    const listener = vi.fn();
    recorder.subscribe(listener);
    await recorder.start();
    vi.advanceTimersByTime(1_000);
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(5); // selecting, recording, ticks
  });

  it('escolhe o codec em ordem: sem vp9, usa vp8', async () => {
    FakeMediaRecorder.supported = new Set(['video/webm;codecs=vp8', 'video/webm']);
    const { recorder } = setup();
    await recorder.start();
    expect(FakeMediaRecorder.instances[0].options.mimeType).toBe('video/webm;codecs=vp8');
  });

  it('para sozinho no limite de 2 min, com a duração limitada a 120 000 ms', async () => {
    const { recorder, stream } = setup();
    await recorder.start();
    vi.advanceTimersByTime(MAX_RECORDING_MS + 5_000);
    const snap = recorder.getSnapshot();
    expect(snap.state).toBe('stopped');
    expect(snap.durationMs).toBe(MAX_RECORDING_MS);
    expect(stream.track.stopped).toBe(true);
  });

  it('encerrar o compartilhamento pela barra do navegador vira "parado" normalmente', async () => {
    const { recorder, stream } = setup();
    await recorder.start();
    vi.advanceTimersByTime(12_000);
    stream.track.onended?.();
    expect(recorder.getSnapshot().state).toBe('stopped');
    expect(recorder.getSnapshot().durationMs).toBe(12_000);
    expect(recorder.getSnapshot().blob).not.toBeNull();
  });

  it('cancelar o diálogo de escolha (NotAllowedError) volta ao início, sem erro', async () => {
    const getDisplayMedia = vi.fn(async () => {
      throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    });
    const { recorder } = setup({ mediaDevices: { getDisplayMedia } });
    await recorder.start();
    expect(recorder.getSnapshot().state).toBe('idle');
    expect(recorder.getSnapshot().error).toBeNull();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('outro erro do getDisplayMedia vira estado de erro, com mensagem', async () => {
    const getDisplayMedia = vi.fn(async () => {
      throw Object.assign(new Error('boom'), { name: 'NotReadableError' });
    });
    const { recorder } = setup({ mediaDevices: { getDisplayMedia } });
    await recorder.start();
    expect(recorder.getSnapshot().state).toBe('error');
    expect(recorder.getSnapshot().error).toBeTruthy();
  });

  it('getDisplayMedia que existe mas recusa (NotSupportedError): mensagem de navegador sem suporte', async () => {
    const getDisplayMedia = vi.fn(async () => {
      throw Object.assign(new Error('Not supported'), { name: 'NotSupportedError' });
    });
    const { recorder } = setup({ mediaDevices: { getDisplayMedia } });
    await recorder.start();
    expect(recorder.getSnapshot()).toMatchObject({ state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE });
  });

  it('gravação sem nenhum byte não vira blob para envio: erro e permite gravar de novo', async () => {
    FakeMediaRecorder.nextData = new Blob([]);
    const { recorder } = setup();
    await recorder.start();
    vi.advanceTimersByTime(3_000);
    recorder.stop();
    expect(recorder.getSnapshot().state).toBe('error');
    expect(recorder.getSnapshot().error).toBe(EMPTY_RECORDING_MESSAGE);
    expect(recorder.getSnapshot().blob).toBeNull();

    FakeMediaRecorder.nextData = new Blob([new Uint8Array([1])]);
    await recorder.start();
    expect(recorder.getSnapshot().state).toBe('recording');
  });

  it('gravação com duração zero (parada no mesmo instante) também não vira blob', async () => {
    const { recorder } = setup();
    await recorder.start();
    recorder.stop();
    expect(recorder.getSnapshot().state).toBe('error');
    expect(recorder.getSnapshot().error).toBe(EMPTY_RECORDING_MESSAGE);
  });

  it('descartar durante a gravação para as tracks, volta ao início e ignora o stop atrasado', async () => {
    const { recorder, stream } = setup();
    await recorder.start();
    vi.advanceTimersByTime(5_000);
    const mediaRecorder = FakeMediaRecorder.instances[0];
    recorder.discard();
    expect(stream.track.stopped).toBe(true);
    expect(recorder.getSnapshot()).toMatchObject({ state: 'idle', blob: null, durationMs: 0, stream: null });
    mediaRecorder.onstop?.(); // evento atrasado do navegador
    expect(recorder.getSnapshot().state).toBe('idle');
    vi.advanceTimersByTime(MAX_RECORDING_MS);
    expect(recorder.getSnapshot().state).toBe('idle');
  });

  it('painel fechado com o diálogo aberto: a tela escolhida depois é liberada na hora', async () => {
    let resolveDialog!: (stream: MediaStream) => void;
    const stream = new FakeStream();
    const getDisplayMedia = vi.fn(() => new Promise<MediaStream>((resolve) => { resolveDialog = resolve; }));
    const { recorder } = setup({ mediaDevices: { getDisplayMedia } });
    const starting = recorder.start();
    expect(recorder.getSnapshot().state).toBe('selecting');
    recorder.dispose();
    resolveDialog(stream as unknown as MediaStream);
    await starting;
    expect(stream.track.stopped).toBe(true);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('regravar a partir de "parado" joga fora o blob anterior e começa outra gravação', async () => {
    const { recorder } = setup();
    await recorder.start();
    vi.advanceTimersByTime(4_000);
    recorder.stop();
    expect(recorder.getSnapshot().blob).not.toBeNull();
    vi.setSystemTime(new Date('2026-12-13T12:10:00.000Z'));
    await recorder.start();
    const snap = recorder.getSnapshot();
    expect(snap.state).toBe('recording');
    expect(snap.blob).toBeNull();
    expect(snap.recordedAt?.toISOString()).toBe('2026-12-13T12:10:00.000Z');
  });

  it('navegador sem getDisplayMedia: bloqueio claro e start não faz nada', async () => {
    const { recorder } = setup({ mediaDevices: {} });
    expect(recorder.supported).toBe(false);
    expect(recorder.getSnapshot()).toMatchObject({ state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE });
    await recorder.start();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('navegador sem MediaRecorder ou sem WebM: não suportado', () => {
    expect(isRecordingSupported({ mediaDevices: { getDisplayMedia: vi.fn() } })).toBe(false);
    FakeMediaRecorder.supported = new Set(['video/mp4']);
    expect(
      isRecordingSupported({
        mediaDevices: { getDisplayMedia: vi.fn() },
        MediaRecorder: FakeMediaRecorder as unknown as RecorderEnvironment['MediaRecorder'],
      })
    ).toBe(false);
  });
});
