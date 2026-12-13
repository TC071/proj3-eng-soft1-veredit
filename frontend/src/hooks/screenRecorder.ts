/**
 * REQ 09 em modo cliente (D98, D103): grava a tela do próprio usuário com `getDisplayMedia` +
 * `MediaRecorder`. Este arquivo só grava (S): não envia nada e não mexe na interface.
 *
 * A lógica fica numa classe sem React para ser testada com dublês (D104); o hook
 * `useScreenRecorder` só a liga ao ciclo de vida do componente.
 */

export type RecorderState = 'idle' | 'selecting' | 'recording' | 'stopped' | 'error';

/** Limite da gravação, o mesmo do backend (D98): 2 min. */
export const MAX_RECORDING_MS = 120_000;

/** Codecs em ordem de preferência; o primeiro aceito pelo navegador vence (D103). */
export const PREFERRED_MIME_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

/** O backend só aceita `video/webm` (sem parâmetros de codec no tipo do arquivo). */
export const RECORDED_MIME_TYPE = 'video/webm';

const TICK_MS = 250;

export const UNSUPPORTED_BROWSER_MESSAGE =
  'Seu navegador não suporta gravação local da tela. Use Chrome ou Edge recentes.';
export const EMPTY_RECORDING_MESSAGE =
  'A gravação ficou vazia (nenhum quadro foi registrado). Grave de novo; nada foi enviado nem cobrado.';
const START_FAILED_MESSAGE = 'Não foi possível iniciar a gravação da tela. Tente de novo.';
const RECORDER_FAILED_MESSAGE = 'A gravação foi interrompida por um erro do navegador. Grave de novo.';

export interface RecorderSnapshot {
  state: RecorderState;
  /** Tempo de gravação; durante `recording` é atualizado a cada 250 ms. Nunca passa de 2 min. */
  durationMs: number;
  /** Disponível quando `state === 'stopped'`. */
  blob: Blob | null;
  /** `video/webm` (normalizado) quando há blob. */
  mimeType: string | null;
  /** Instante em que a gravação começou (vai para `recordedAtUtc` no envio). */
  recordedAt: Date | null;
  /** Stream ao vivo, para a pré-visualização durante `recording`. */
  stream: MediaStream | null;
  error: string | null;
}

/** Dependências do navegador, injetáveis para os testes. */
export interface RecorderEnvironment {
  mediaDevices?: { getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream> };
  MediaRecorder?: {
    new (stream: MediaStream, options?: MediaRecorderOptions): MediaRecorder;
    isTypeSupported?: (type: string) => boolean;
  };
  now?: () => number;
}

function browserEnvironment(): RecorderEnvironment {
  if (typeof window === 'undefined') return {};
  return {
    mediaDevices: typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined,
    MediaRecorder: (window as any).MediaRecorder,
  };
}

/** Primeiro tipo WebM aceito pelo navegador, ou null se nenhum for. */
export function pickMimeType(env: RecorderEnvironment): string | null {
  const Recorder = env.MediaRecorder;
  if (!Recorder) return null;
  // Sem isTypeSupported (navegadores antigos), tenta o WebM puro
  if (typeof Recorder.isTypeSupported !== 'function') return RECORDED_MIME_TYPE;
  return PREFERRED_MIME_TYPES.find((type) => Recorder.isTypeSupported!(type)) ?? null;
}

/** O navegador tem `getDisplayMedia` e um `MediaRecorder` que grava WebM. */
export function isRecordingSupported(env: RecorderEnvironment = browserEnvironment()): boolean {
  return typeof env.mediaDevices?.getDisplayMedia === 'function' && pickMimeType(env) !== null;
}

/** O usuário fechou o diálogo de escolha da aba/janela sem escolher (não é erro). */
function isUserCancel(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'NotAllowedError' || name === 'AbortError';
}

export class ScreenRecorder {
  private snapshot: RecorderSnapshot = {
    state: 'idle',
    durationMs: 0,
    blob: null,
    mimeType: null,
    recordedAt: null,
    stream: null,
    error: null,
  };
  private readonly listeners = new Set<() => void>();
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAtMs = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private limitTimer: ReturnType<typeof setTimeout> | null = null;
  /** Cada gravação tem uma geração; eventos atrasados de uma gravação descartada são ignorados. */
  private generation = 0;
  private readonly env: RecorderEnvironment;
  private readonly now: () => number;

  constructor(env: RecorderEnvironment = browserEnvironment()) {
    this.env = env;
    this.now = env.now ?? (() => Date.now());
    if (!isRecordingSupported(env)) {
      this.snapshot = { ...this.snapshot, state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE };
    }
  }

  get supported(): boolean {
    return isRecordingSupported(this.env);
  }

  getSnapshot = (): RecorderSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Abre o diálogo do navegador e começa a gravar a aba/janela escolhida. */
  start = async (): Promise<void> => {
    if (!this.supported) {
      this.update({ state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE });
      return;
    }
    if (this.snapshot.state === 'selecting' || this.snapshot.state === 'recording') return;

    this.reset();
    const generation = this.generation;
    this.update({ state: 'selecting' });

    let stream: MediaStream;
    try {
      // Só vídeo: a prova é visual, sem áudio
      stream = await this.env.mediaDevices!.getDisplayMedia!({ video: true, audio: false });
    } catch (err) {
      if (generation !== this.generation) return;
      // Cancelar o diálogo volta ao início, sem mensagem de erro
      if (isUserCancel(err)) this.update({ state: 'idle' });
      // A API existe, mas o navegador não deixa capturar a tela (ex.: navegador embutido)
      else if ((err as { name?: string } | null)?.name === 'NotSupportedError') {
        this.update({ state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE });
      } else this.update({ state: 'error', error: START_FAILED_MESSAGE });
      return;
    }
    if (generation !== this.generation) {
      // Descartado enquanto o diálogo estava aberto (painel fechado): libera a tela escolhida
      stopTracks(stream);
      return;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new this.env.MediaRecorder!(stream, { mimeType: pickMimeType(this.env)! });
    } catch {
      stopTracks(stream);
      this.update({ state: 'error', error: UNSUPPORTED_BROWSER_MESSAGE });
      return;
    }

    this.recorder = recorder;
    this.chunks = [];
    recorder.ondataavailable = (event: BlobEvent) => {
      if (generation === this.generation && event.data && event.data.size > 0) this.chunks.push(event.data);
    };
    recorder.onstop = () => {
      if (generation === this.generation) this.finish(stream);
    };
    recorder.onerror = () => {
      if (generation !== this.generation) return;
      this.cleanupRecording(stream);
      this.update({ state: 'error', error: RECORDER_FAILED_MESSAGE, stream: null });
    };

    // O usuário encerrou o compartilhamento pela barra do navegador: conta como "Parar"
    for (const track of stream.getVideoTracks()) {
      track.onended = () => {
        if (generation === this.generation) this.stop();
      };
    }

    this.startedAtMs = this.now();
    // Partes de 1 s: se o navegador cair no meio, o que já foi gravado está em chunks
    recorder.start(1000);
    this.ticker = setInterval(() => this.tick(), TICK_MS);
    this.limitTimer = setTimeout(() => this.stop(), MAX_RECORDING_MS);
    this.update({ state: 'recording', recordedAt: new Date(this.startedAtMs), stream, durationMs: 0 });
  };

  /** Encerra a gravação; o blob fica pronto quando o MediaRecorder entrega o último pedaço. */
  stop = (): void => {
    if (this.snapshot.state !== 'recording' || !this.recorder) return;
    this.clearTimers();
    this.update({ durationMs: this.elapsed() });
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    else this.finish(this.snapshot.stream);
  };

  /** Joga fora a gravação (em andamento ou pronta) e volta ao início. */
  discard = (): void => {
    this.reset();
    this.update({ state: this.supported ? 'idle' : 'error', error: this.supported ? null : UNSUPPORTED_BROWSER_MESSAGE });
  };

  /**
   * Fim do uso (componente desmontado): para as tracks e esquece a gravação. Não avisa os
   * assinantes (o componente já saiu) e não os remove: no StrictMode o React desmonta e monta
   * de novo, e a assinatura é refeita pelo próprio useSyncExternalStore.
   */
  dispose = (): void => {
    this.reset();
  };

  private tick(): void {
    const elapsed = this.elapsed();
    this.update({ durationMs: elapsed });
    if (elapsed >= MAX_RECORDING_MS) this.stop();
  }

  /** Tempo decorrido, limitado a 2 min: o backend recusa duração declarada acima disso. */
  private elapsed(): number {
    return Math.min(Math.max(0, this.now() - this.startedAtMs), MAX_RECORDING_MS);
  }

  private finish(stream: MediaStream | null): void {
    const durationMs = this.snapshot.durationMs || this.elapsed();
    this.cleanupRecording(stream);
    const blob = new Blob(this.chunks, { type: RECORDED_MIME_TYPE });
    this.chunks = [];
    if (blob.size === 0 || durationMs <= 0) {
      // O backend recusaria (arquivo vazio / duração zero): nem oferece o envio
      this.update({ state: 'error', error: EMPTY_RECORDING_MESSAGE, stream: null, blob: null, durationMs: 0 });
      return;
    }
    this.update({ state: 'stopped', blob, mimeType: RECORDED_MIME_TYPE, durationMs, stream: null });
  }

  private cleanupRecording(stream: MediaStream | null): void {
    this.clearTimers();
    if (stream) stopTracks(stream);
    if (this.recorder) {
      this.recorder.ondataavailable = null;
      this.recorder.onstop = null;
      this.recorder.onerror = null;
    }
    this.recorder = null;
  }

  /** Para tudo da gravação atual e invalida eventos atrasados dela. */
  private reset(): void {
    this.generation++;
    const recorder = this.recorder;
    const stream = this.snapshot.stream;
    this.cleanupRecording(stream);
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // já parado
      }
    }
    this.chunks = [];
    this.snapshot = { ...this.snapshot, durationMs: 0, blob: null, mimeType: null, recordedAt: null, stream: null, error: null };
  }

  private clearTimers(): void {
    if (this.ticker) clearInterval(this.ticker);
    if (this.limitTimer) clearTimeout(this.limitTimer);
    this.ticker = null;
    this.limitTimer = null;
  }

  private update(patch: Partial<RecorderSnapshot>): void {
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
