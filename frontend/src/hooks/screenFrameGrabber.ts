/**
 * D118: captura de tela em baixa integridade. O usuário escolhe uma aba ou janela com
 * `getDisplayMedia`, vê a prévia ao vivo e captura UM quadro, que vira PNG num canvas.
 * Só captura (S): não envia nada e não mexe na interface. Classe sem React, com o navegador
 * injetado, para ser testada no Node com dublês (D104, como o ScreenRecorder).
 */

export type FrameGrabberState = 'idle' | 'selecting' | 'live' | 'grabbing' | 'captured' | 'error';

/** Limite do backend (D118): 10 MiB. */
export const SCREENSHOT_MAX_BYTES = 10 * 1024 * 1024;

export const FRAME_UNSUPPORTED_MESSAGE =
  'Seu navegador não permite capturar a tela. Use Chrome, Edge ou Firefox recentes num computador.';
const START_FAILED_MESSAGE = 'Não foi possível iniciar a captura da tela. Tente de novo.';
const GRAB_FAILED_MESSAGE = 'Não foi possível capturar o quadro da tela. Tente de novo.';
export const EMPTY_FRAME_MESSAGE = 'O quadro capturado ficou vazio. Capture de novo; nada foi enviado nem cobrado.';
export const FRAME_TOO_LARGE_MESSAGE =
  'A imagem passou de 10 MB. Capture uma janela menor ou reduza o zoom da página e capture de novo.';
const SHARING_ENDED_MESSAGE = 'O compartilhamento da tela foi encerrado antes da captura. Escolha a tela de novo.';

export interface GrabbedFrame {
  blob: Blob;
  width: number;
  height: number;
}

export interface FrameGrabberSnapshot {
  state: FrameGrabberState;
  /** Stream ao vivo, para a prévia durante `live`. */
  stream: MediaStream | null;
  /** PNG capturado, em `captured`. */
  blob: Blob | null;
  width: number;
  height: number;
  /** Instante do quadro (vai como `capturedAtUtc` no envio). */
  capturedAt: Date | null;
  error: string | null;
}

/** Dependências do navegador, injetáveis para os testes. */
export interface FrameGrabberEnvironment {
  mediaDevices?: { getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream> };
  /** Desenha o quadro atual do stream num canvas e devolve o PNG (no navegador: <video> + canvas). */
  grabFrame?: (stream: MediaStream) => Promise<GrabbedFrame>;
  now?: () => number;
}

export function isFrameCaptureSupported(env: FrameGrabberEnvironment = browserEnvironment()): boolean {
  return typeof env.mediaDevices?.getDisplayMedia === 'function';
}

function browserEnvironment(): FrameGrabberEnvironment {
  if (typeof window === 'undefined') return {};
  return {
    mediaDevices: typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined,
    grabFrame: grabFrameWithCanvas,
  };
}

/** Implementação do navegador: um <video> fora da tela recebe o stream e o canvas copia o quadro. */
export async function grabFrameWithCanvas(stream: MediaStream): Promise<GrabbedFrame> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
    if (!video.videoWidth) await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width || !canvas.height) throw new Error('canvas indisponível');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG não gerado');
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    video.pause();
    video.srcObject = null;
  }
}

function isUserCancel(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'NotAllowedError' || name === 'AbortError';
}

export class ScreenFrameGrabber {
  private snapshot: FrameGrabberSnapshot = {
    state: 'idle',
    stream: null,
    blob: null,
    width: 0,
    height: 0,
    capturedAt: null,
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  /** Eventos atrasados de uma seleção descartada são ignorados. */
  private generation = 0;
  private readonly env: FrameGrabberEnvironment;
  private readonly now: () => number;

  constructor(env: FrameGrabberEnvironment = browserEnvironment()) {
    this.env = env;
    this.now = env.now ?? (() => Date.now());
    if (!this.supported) this.snapshot = { ...this.snapshot, state: 'error', error: FRAME_UNSUPPORTED_MESSAGE };
  }

  get supported(): boolean {
    return isFrameCaptureSupported(this.env) && typeof this.env.grabFrame === 'function';
  }

  getSnapshot = (): FrameGrabberSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Abre o diálogo do navegador; com a tela escolhida, mostra a prévia ao vivo. */
  start = async (): Promise<void> => {
    if (!this.supported) {
      this.update({ state: 'error', error: FRAME_UNSUPPORTED_MESSAGE });
      return;
    }
    if (this.snapshot.state === 'selecting' || this.snapshot.state === 'grabbing') return;
    this.reset();
    const generation = this.generation;
    this.update({ state: 'selecting' });

    let stream: MediaStream;
    try {
      stream = await this.env.mediaDevices!.getDisplayMedia!({ video: true, audio: false });
    } catch (err) {
      if (generation !== this.generation) return;
      if (isUserCancel(err)) this.update({ state: 'idle' });
      else if ((err as { name?: string } | null)?.name === 'NotSupportedError') {
        this.update({ state: 'error', error: FRAME_UNSUPPORTED_MESSAGE });
      } else this.update({ state: 'error', error: START_FAILED_MESSAGE });
      return;
    }
    if (generation !== this.generation) {
      stopTracks(stream);
      return;
    }
    // O usuário encerrou o compartilhamento pela barra do navegador antes de capturar
    for (const track of stream.getVideoTracks()) {
      track.onended = () => {
        if (generation !== this.generation || this.snapshot.state !== 'live') return;
        this.releaseStream();
        this.update({ state: 'error', error: SHARING_ENDED_MESSAGE, stream: null });
      };
    }
    this.update({ state: 'live', stream });
  };

  /** Captura o quadro atual da tela escolhida e encerra o compartilhamento. */
  capture = async (): Promise<void> => {
    const stream = this.snapshot.stream;
    if (this.snapshot.state !== 'live' || !stream) return;
    const generation = this.generation;
    const capturedAt = new Date(this.now());
    this.update({ state: 'grabbing' });
    let frame: GrabbedFrame;
    try {
      frame = await this.env.grabFrame!(stream);
    } catch {
      if (generation !== this.generation) return;
      this.releaseStream();
      this.update({ state: 'error', error: GRAB_FAILED_MESSAGE, stream: null });
      return;
    }
    if (generation !== this.generation) return;
    // Um quadro só: o compartilhamento termina aqui (o indicador do navegador some)
    this.releaseStream();
    if (frame.blob.size === 0 || !frame.width || !frame.height) {
      this.update({ state: 'error', error: EMPTY_FRAME_MESSAGE, stream: null });
      return;
    }
    if (frame.blob.size > SCREENSHOT_MAX_BYTES) {
      this.update({ state: 'error', error: FRAME_TOO_LARGE_MESSAGE, stream: null });
      return;
    }
    this.update({ state: 'captured', stream: null, blob: frame.blob, width: frame.width, height: frame.height, capturedAt });
  };

  /** Joga fora a captura (ou a tela escolhida) e volta ao início. */
  discard = (): void => {
    this.reset();
    this.update({ state: this.supported ? 'idle' : 'error', error: this.supported ? null : FRAME_UNSUPPORTED_MESSAGE });
  };

  /** Fim do uso (componente desmontado): libera a tela sem avisar ninguém. */
  dispose = (): void => {
    this.reset();
  };

  private releaseStream(): void {
    const stream = this.snapshot.stream;
    if (stream) stopTracks(stream);
  }

  private reset(): void {
    this.generation++;
    this.releaseStream();
    this.snapshot = { ...this.snapshot, stream: null, blob: null, width: 0, height: 0, capturedAt: null, error: null };
  }

  private update(patch: Partial<FrameGrabberSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}
