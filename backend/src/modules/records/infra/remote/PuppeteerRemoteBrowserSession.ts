import { rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Browser, CDPSession, Page } from 'puppeteer';
import { RemoteBrowserSession } from '../../domain/remote/IRemoteBrowserLauncher';
import { RemoteScreenNotice } from '../../domain/remote/IRemoteScreen';
import { RemoteRecordingStateError } from '../../domain/remote/RemoteSessionErrors';
import { RemoteFrame, RemoteInputEvent, RemoteRecordingResult, RemoteVisitedUrl } from '../../domain/remote/RemoteTypes';
import { IFrameRecorder } from './FfmpegFrameRecorder';
import { toCdpCommand } from './cdpInput';

const NAVIGATION_TIMEOUT_MS = 30_000;

/**
 * Spike D01: uma sessão de navegador remoto sobre Puppeteer/CDP.
 * - L: implementa IRemoteScreen + IRemoteRecorder (RemoteBrowserSession) sem que os casos de uso
 *   saibam do CDP.
 * - S: transmite quadros, repassa entrada, grava (delegando ao IFrameRecorder) e se desmonta.
 * Um só `Page.startScreencast` alimenta a tela do usuário e o gravador (abordagem 002a).
 */
export class PuppeteerRemoteBrowserSession implements RemoteBrowserSession {
  private readonly frameListeners = new Set<(frame: RemoteFrame) => void>();
  private readonly noticeListeners = new Set<(notice: RemoteScreenNotice) => void>();
  private readonly visited: RemoteVisitedUrl[] = [];
  private lastFrame: RemoteFrame | null = null;
  private recorder: IFrameRecorder | null = null;
  private recordingStartedAt: Date | null = null;
  private recordingOutputDir = '';
  private closed = false;

  constructor(
    private readonly browser: Browser,
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly userDataDir: string,
    readonly viewport: { width: number; height: number },
    private readonly recorderFactory: () => IFrameRecorder,
    private readonly screencastQuality: number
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
      this.recorder?.pushFrame(frame.jpeg);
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
    this.browser.on('disconnected', () => {
      if (!this.closed) void this.close('o navegador remoto parou');
    });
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
    return this.recorder !== null;
  }

  async startRecording(outputDir: string): Promise<void> {
    if (this.recorder) throw new RemoteRecordingStateError('A gravação já está em andamento.');
    const recorder = this.recorderFactory();
    await recorder.start(outputDir, this.lastFrame?.jpeg ?? null);
    this.recorder = recorder;
    this.recordingStartedAt = new Date();
    this.recordingOutputDir = outputDir;
  }

  async stopRecording(): Promise<RemoteRecordingResult> {
    const recorder = this.recorder;
    const startedAt = this.recordingStartedAt;
    if (!recorder || !startedAt) throw new RemoteRecordingStateError('Nenhuma gravação em andamento.');
    this.recorder = null;
    this.recordingStartedAt = null;
    const stoppedAt = new Date();
    const result = await recorder.stop();

    // URL aberta no início da gravação + as visitadas durante ela
    const before = this.visited.filter((v) => v.atUtc < startedAt.toISOString());
    const during = this.visited.filter((v) => v.atUtc >= startedAt.toISOString());
    const visitedUrls = [...before.slice(-1), ...during];
    const urlsFilePath = join(this.recordingOutputDir || dirname(result.filePath), 'urls.json');
    await writeFile(
      urlsFilePath,
      JSON.stringify(
        { startedAtUtc: startedAt.toISOString(), stoppedAtUtc: stoppedAt.toISOString(), userAgent: await this.browser.userAgent(), visitedUrls },
        null,
        2
      )
    );
    return {
      filePath: result.filePath,
      urlsFilePath,
      startedAtUtc: startedAt.toISOString(),
      stoppedAtUtc: stoppedAt.toISOString(),
      durationMs: stoppedAt.getTime() - startedAt.getTime(),
      framesWritten: result.framesWritten,
      framesReceived: result.framesReceived,
      bytes: result.bytes,
      visitedUrls,
    };
  }

  /** Fecha o navegador e apaga o perfil temporário (cookies, cache, storage). */
  async close(reason: string): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.recorder) await this.stopRecording().catch(() => {});
    this.emitNotice({ type: 'closed', reason });
    this.frameListeners.clear();
    this.noticeListeners.clear();
    await this.browser.close().catch(() => {});
    this.browser.process()?.kill('SIGKILL');
    await rm(this.userDataDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  /** Para o script de medição (pergunta 004): PID do processo principal do Chromium. */
  browserPid(): number | undefined {
    return this.browser.process()?.pid;
  }
}

function shortError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.split('\n')[0].slice(0, 120);
}
