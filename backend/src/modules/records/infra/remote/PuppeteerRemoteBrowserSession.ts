import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Browser, CDPSession, HTTPResponse, Page } from 'puppeteer';
import { RemoteBrowserSession } from '../../domain/remote/IRemoteBrowserLauncher';
import { RemoteScreenNotice } from '../../domain/remote/IRemoteScreen';
import { RemoteRecordingStateError } from '../../domain/remote/RemoteSessionErrors';
import {
  RemoteFrame,
  RemoteInputEvent,
  RemoteMainResponse,
  RemoteRecording,
  RemoteVisitedUrl,
} from '../../domain/remote/RemoteTypes';
import { FrameRecorderResult, IFrameRecorder } from './FfmpegFrameRecorder';
import { toCdpCommand } from './cdpInput';

const NAVIGATION_TIMEOUT_MS = 30_000;
/** D117: cabeçalhos da resposta que não vão para a prova (sessão do site no navegador do servidor). */
const PRIVATE_RESPONSE_HEADERS = new Set(['set-cookie', 'set-cookie2']);

export interface RemoteSessionRecordingOptions {
  /** Onde ficam os arquivos temporários da gravação (apagados ao parar ou descartar). */
  workDir: string;
  /** Tempo máximo de uma gravação (D98: 2 min). */
  maxRecordingMs: number;
}

interface ActiveRecording {
  recorder: IFrameRecorder;
  dir: string;
  startedAt: Date;
  /** Preenchido quando a gravação para (no tempo máximo ou no Parar). */
  stoppedAt?: Date;
  result?: Promise<FrameRecorderResult>;
  limitTimer: NodeJS.Timeout;
  reachedMaxDuration: boolean;
}

/**
 * D01, D117: uma sessão de navegador remoto sobre Puppeteer/CDP.
 * - L: implementa IRemoteScreen + IRemoteRecorder (RemoteBrowserSession) sem que os casos de uso
 *   saibam do CDP.
 * - S: transmite quadros, repassa entrada, grava (delegando ao IFrameRecorder) e se desmonta.
 * Um só `Page.startScreencast` alimenta a tela do usuário e o gravador (abordagem 002a do spike).
 */
export class PuppeteerRemoteBrowserSession implements RemoteBrowserSession {
  private readonly frameListeners = new Set<(frame: RemoteFrame) => void>();
  private readonly noticeListeners = new Set<(notice: RemoteScreenNotice) => void>();
  private readonly visited: RemoteVisitedUrl[] = [];
  private lastFrame: RemoteFrame | null = null;
  private recording: ActiveRecording | null = null;
  private initialResponse: RemoteMainResponse | undefined;
  private closed = false;

  constructor(
    private readonly browser: Browser,
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly userDataDir: string,
    readonly viewport: { width: number; height: number },
    private readonly recorderFactory: () => IFrameRecorder,
    private readonly screencastQuality: number,
    private readonly recordingOptions: RemoteSessionRecordingOptions
  ) {}

  /** Liga o screencast e os eventos de navegação. Chamado pelo launcher logo depois de abrir. */
  async start(): Promise<void> {
    this.cdp.on('Page.screencastFrame', (event) => {
      // Confirma já: o Chrome só manda o próximo quadro depois da confirmação
      this.cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
      const frame: RemoteFrame = {
        jpeg: Buffer.from(event.data, 'base64'),
        cssWidth: event.metadata.deviceWidth,
        cssHeight: event.metadata.deviceHeight,
        capturedAtMs: event.metadata.timestamp ? Math.round(event.metadata.timestamp * 1000) : Date.now(),
      };
      this.lastFrame = frame;
      if (this.recording && !this.recording.stoppedAt) this.recording.recorder.pushFrame(frame.jpeg);
      for (const listener of this.frameListeners) listener(frame);
    });
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: this.screencastQuality,
      maxWidth: this.viewport.width,
      maxHeight: this.viewport.height,
      everyNthFrame: 1,
    });

    this.page.on('framenavigated', (frame) => {
      if (frame !== this.page.mainFrame()) return;
      const entry = { url: frame.url(), atUtc: new Date().toISOString() };
      this.visited.push(entry);
      this.emitNotice({ type: 'navigated', ...entry });
    });
    // D117: resposta principal da primeira navegação (o endereço do registro), depois dos redirecionamentos
    this.page.on('response', (response: HTTPResponse) => this.rememberInitialResponse(response));
    this.browser.on('disconnected', () => {
      if (!this.closed) void this.close('o navegador remoto parou');
    });
  }

  private rememberInitialResponse(response: HTTPResponse): void {
    if (this.initialResponse) return;
    const request = response.request();
    if (!request.isNavigationRequest() || request.frame() !== this.page.mainFrame()) return;
    const status = response.status();
    if (status >= 300 && status < 400) return; // redirecionamento: espera a resposta final
    const responseHeaders: Record<string, string> = {};
    for (const [name, value] of Object.entries(response.headers())) {
      if (!PRIVATE_RESPONSE_HEADERS.has(name.toLowerCase())) responseHeaders[name] = value;
    }
    this.initialResponse = {
      url: response.url(),
      httpStatus: status,
      httpStatusText: response.statusText() || undefined,
      responseHeaders,
      serverIp: response.remoteAddress()?.ip || undefined,
    };
  }

  emitNotice(notice: RemoteScreenNotice): void {
    for (const listener of this.noticeListeners) listener(notice);
  }

  onFrame(listener: (frame: RemoteFrame) => void): () => void {
    this.frameListeners.add(listener);
    if (this.lastFrame) listener(this.lastFrame); // quem chega vê a tela atual na hora
    return () => this.frameListeners.delete(listener);
  }

  onNotice(listener: (notice: RemoteScreenNotice) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  currentUrl(): string {
    return this.closed ? '' : this.page.url();
  }

  isClosed(): boolean {
    return this.closed;
  }

  async dispatch(event: RemoteInputEvent): Promise<void> {
    if (this.closed) return;
    switch (event.type) {
      // Navegação não é esperada: a fila de entrada (teclas, cliques) não fica parada durante o carregamento
      case 'navigate':
        void this.page.goto(event.url, { timeout: NAVIGATION_TIMEOUT_MS }).catch((err) => {
          if (!this.closed) this.emitNotice({ type: 'blocked', message: `Não foi possível abrir o endereço (${shortError(err)}).` });
        });
        return;
      case 'back':
        void this.page.goBack({ timeout: NAVIGATION_TIMEOUT_MS }).catch(() => {});
        return;
      case 'reload':
        void this.page.reload({ timeout: NAVIGATION_TIMEOUT_MS }).catch(() => {});
        return;
      default: {
        const command = toCdpCommand(event);
        if (command) await this.cdp.send(command.method as any, command.params as any);
      }
    }
  }

  isRecording(): boolean {
    return this.recording !== null;
  }

  async startRecording(): Promise<void> {
    if (this.closed) throw new RemoteRecordingStateError('A sessão do navegador remoto já foi encerrada.');
    if (this.recording) throw new RemoteRecordingStateError('A gravação já está em andamento.');
    const dir = await mkdtemp(join(this.recordingOptions.workDir, 'veridit-gravacao-'));
    const recorder = this.recorderFactory();
    try {
      await recorder.start(dir, this.lastFrame?.jpeg ?? null);
    } catch (err) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
    const active: ActiveRecording = {
      recorder,
      dir,
      startedAt: new Date(),
      reachedMaxDuration: false,
      limitTimer: setTimeout(() => this.stopAtLimit(active), this.recordingOptions.maxRecordingMs),
    };
    this.recording = active;
  }

  /** Tempo máximo: o vídeo para aqui (fica cortado no limite) e a tela é avisada para concluir. */
  private stopAtLimit(active: ActiveRecording): void {
    if (this.recording !== active || active.stoppedAt) return;
    active.reachedMaxDuration = true;
    active.stoppedAt = new Date();
    active.result = active.recorder.stop();
    active.result.catch(() => {}); // o erro aparece no stopRecording
    this.emitNotice({ type: 'recording-limit', maxDurationMs: this.recordingOptions.maxRecordingMs });
  }

  async stopRecording(): Promise<RemoteRecording> {
    const active = this.recording;
    if (!active) throw new RemoteRecordingStateError('Nenhuma gravação em andamento.');
    this.recording = null;
    clearTimeout(active.limitTimer);
    if (!active.stoppedAt) {
      active.stoppedAt = new Date();
      active.result = active.recorder.stop();
    }
    const stoppedAt = active.stoppedAt;
    try {
      const result = await active.result!;
      const video = await readFile(result.filePath);
      const startedIso = active.startedAt.toISOString();
      const stoppedIso = stoppedAt.toISOString();
      // URL aberta no início da gravação + as visitadas durante ela (até o fim)
      const before = this.visited.filter((v) => v.atUtc < startedIso);
      const during = this.visited.filter((v) => v.atUtc >= startedIso && v.atUtc <= stoppedIso);
      return {
        video,
        mimeType: 'video/webm',
        startedAtUtc: startedIso,
        stoppedAtUtc: stoppedIso,
        durationMs: stoppedAt.getTime() - active.startedAt.getTime(),
        reachedMaxDuration: active.reachedMaxDuration,
        visitedUrls: [...before.slice(-1), ...during],
        initialResponse: this.initialResponse,
        userAgent: await this.browser.userAgent(),
        viewport: { ...this.viewport },
        framesWritten: result.framesWritten,
        framesReceived: result.framesReceived,
      };
    } finally {
      // D01: o arquivo temporário não fica no servidor; a prova vai pelo IStorageProvider
      await rm(active.dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async discardRecording(): Promise<void> {
    const active = this.recording;
    if (!active) return;
    this.recording = null;
    clearTimeout(active.limitTimer);
    if (!active.result) active.result = active.recorder.stop();
    await active.result.catch(() => undefined);
    await rm(active.dir, { recursive: true, force: true }).catch(() => {});
  }

  /** Fecha o navegador e apaga o perfil temporário (cookies, cache, storage) e a gravação em andamento. */
  async close(reason: string): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.discardRecording().catch(() => {});
    this.emitNotice({ type: 'closed', reason });
    this.frameListeners.clear();
    this.noticeListeners.clear();
    await this.browser.close().catch(() => {});
    this.browser.process()?.kill('SIGKILL');
    await rm(this.userDataDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

function shortError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.split('\n')[0].slice(0, 120);
}
