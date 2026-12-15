import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_FRAME_MESSAGE,
  FRAME_TOO_LARGE_MESSAGE,
  FRAME_UNSUPPORTED_MESSAGE,
  SCREENSHOT_MAX_BYTES,
  ScreenFrameGrabber,
} from '../src/hooks/screenFrameGrabber';

/** D118 (D104): captura de um quadro da tela com o navegador trocado por dublês. */

function fakeStream() {
  const track: any = { stopped: false, onended: null as null | (() => void), stop() { track.stopped = true; } };
  const stream: any = { getTracks: () => [track], getVideoTracks: () => [track] };
  return { stream: stream as MediaStream, track };
}

function setup(options: { grab?: () => Promise<any>; display?: () => Promise<MediaStream> } = {}) {
  const { stream, track } = fakeStream();
  const getDisplayMedia = vi.fn(options.display ?? (async () => stream));
  const grabFrame = vi.fn(options.grab ?? (async () => ({ blob: new Blob([new Uint8Array(100)], { type: 'image/png' }), width: 1280, height: 720 })));
  const grabber = new ScreenFrameGrabber({ mediaDevices: { getDisplayMedia }, grabFrame, now: () => Date.UTC(2026, 11, 15, 12) });
  return { grabber, stream, track, getDisplayMedia, grabFrame };
}

describe('ScreenFrameGrabber (D118)', () => {
  it('escolhe a tela, mostra ao vivo, captura um quadro PNG e encerra o compartilhamento', async () => {
    const { grabber, track, getDisplayMedia } = setup();
    expect(grabber.getSnapshot().state).toBe('idle');
    await grabber.start();
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false });
    expect(grabber.getSnapshot().state).toBe('live');
    await grabber.capture();
    const snap = grabber.getSnapshot();
    expect(snap).toMatchObject({ state: 'captured', width: 1280, height: 720, stream: null });
    expect(snap.blob?.size).toBe(100);
    expect(snap.capturedAt?.toISOString()).toBe('2026-12-15T12:00:00.000Z');
    expect(track.stopped).toBe(true);
  });

  it('cancelar o diálogo volta ao início sem erro', async () => {
    const { grabber } = setup({ display: async () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) });
    await grabber.start();
    expect(grabber.getSnapshot()).toMatchObject({ state: 'idle', error: null });
  });

  it('navegador sem getDisplayMedia: erro de suporte desde o início', () => {
    const grabber = new ScreenFrameGrabber({ mediaDevices: {}, grabFrame: async () => ({}) as any });
    expect(grabber.supported).toBe(false);
    expect(grabber.getSnapshot()).toMatchObject({ state: 'error', error: FRAME_UNSUPPORTED_MESSAGE });
  });

  it('quadro vazio ou acima de 10 MB: erro e nada para enviar', async () => {
    const empty = setup({ grab: async () => ({ blob: new Blob([]), width: 0, height: 0 }) });
    await empty.grabber.start();
    await empty.grabber.capture();
    expect(empty.grabber.getSnapshot()).toMatchObject({ state: 'error', error: EMPTY_FRAME_MESSAGE, blob: null });

    const big = setup({ grab: async () => ({ blob: { size: SCREENSHOT_MAX_BYTES + 1 } as Blob, width: 8000, height: 8000 }) });
    await big.grabber.start();
    await big.grabber.capture();
    expect(big.grabber.getSnapshot()).toMatchObject({ state: 'error', error: FRAME_TOO_LARGE_MESSAGE });
  });

  it('compartilhamento encerrado pela barra do navegador antes de capturar', async () => {
    const { grabber, track } = setup();
    await grabber.start();
    track.onended!();
    expect(grabber.getSnapshot().state).toBe('error');
    expect(track.stopped).toBe(true);
  });

  it('refazer descarta o quadro anterior; descartar com o painel fechado libera a tela escolhida', async () => {
    const { grabber } = setup();
    await grabber.start();
    await grabber.capture();
    await grabber.start();
    expect(grabber.getSnapshot()).toMatchObject({ state: 'live', blob: null });

    // painel fechado com o diálogo aberto: a tela escolhida depois é liberada na hora
    let resolve!: (s: MediaStream) => void;
    const late = fakeStream();
    const pending = setup({ display: () => new Promise((r) => (resolve = r)) });
    const starting = pending.grabber.start();
    pending.grabber.dispose();
    resolve(late.stream);
    await starting;
    expect(late.track.stopped).toBe(true);
  });
});
