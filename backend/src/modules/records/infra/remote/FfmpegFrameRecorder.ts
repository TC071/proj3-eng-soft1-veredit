import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export interface FrameRecorderResult {
  filePath: string;
  framesWritten: number;
  framesReceived: number;
  framesSkipped: number;
  bytes: number;
}

/** O que a sessão precisa de um gravador de quadros (troca fácil por outro encoder). */
export interface IFrameRecorder {
  start(outputDir: string, firstFrame: Buffer | null): Promise<void>;
  pushFrame(jpeg: Buffer): void;
  stop(): Promise<FrameRecorderResult>;
}

/**
 * Spike D01, abordagem 002a: reaproveita os quadros JPEG do screencast que já vão para o usuário
 * e os entrega ao ffmpeg (um screencast só alimentando as duas saídas).
 * O screencast só manda quadro quando a tela muda; para o vídeo ter a duração real, um timer
 * reescreve o último quadro no ritmo fixo (`fps`).
 * - S: só codifica quadros em WebM. - D: a sessão depende de IFrameRecorder, não do ffmpeg.
 */
export class FfmpegFrameRecorder implements IFrameRecorder {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private timer: NodeJS.Timeout | null = null;
  private latest: Buffer | null = null;
  private filePath = '';
  private framesWritten = 0;
  private framesReceived = 0;
  private framesSkipped = 0;
  private waitingDrain = false;
  private exited: Promise<number | null> = Promise.resolve(null);
  private stderrTail = '';

  constructor(
    private readonly fps = 10,
    private readonly ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg'
  ) {}

  async start(outputDir: string, firstFrame: Buffer | null): Promise<void> {
    await mkdir(outputDir, { recursive: true });
    this.filePath = join(outputDir, 'gravacao.webm');
    this.latest = firstFrame;
    const proc = spawn(this.ffmpegPath, [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(this.fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
      // Sem -threads, o libvpx abre uma thread por núcleo e gasta ~10x mais CPU no WSL (medido no spike)
      '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '2', '-lag-in-frames', '0', '-b:v', '1500k',
      '-an', '-y', this.filePath,
    ]);
    this.proc = proc;
    proc.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-2000);
    });
    proc.stdin.on('error', () => {}); // ffmpeg saiu: o erro aparece no stop
    this.exited = new Promise((resolve) => proc.on('close', (code) => resolve(code)));
    await new Promise<void>((resolve, reject) => {
      proc.once('spawn', () => resolve());
      proc.once('error', (err) => reject(new Error(`Não foi possível iniciar o ffmpeg: ${err.message}`)));
    });
    this.timer = setInterval(() => this.writeLatest(), 1000 / this.fps);
  }

  pushFrame(jpeg: Buffer): void {
    this.latest = jpeg;
    this.framesReceived++;
  }

  private writeLatest(): void {
    if (!this.proc || !this.latest) return;
    if (this.waitingDrain) {
      this.framesSkipped++;
      return;
    }
    this.framesWritten++;
    if (!this.proc.stdin.write(this.latest)) {
      this.waitingDrain = true;
      this.proc.stdin.once('drain', () => (this.waitingDrain = false));
    }
  }

  async stop(): Promise<FrameRecorderResult> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const proc = this.proc;
    this.proc = null;
    if (!proc) throw new Error('Gravador não iniciado.');
    proc.stdin.end();
    const code = await Promise.race([
      this.exited,
      new Promise<number | null>((resolve) => setTimeout(() => resolve(-1), 15_000)),
    ]);
    if (code === -1) proc.kill('SIGKILL');
    if (code !== 0) throw new Error(`ffmpeg terminou com código ${code}: ${this.stderrTail.trim()}`);
    const { size } = await stat(this.filePath);
    return {
      filePath: this.filePath,
      framesWritten: this.framesWritten,
      framesReceived: this.framesReceived,
      framesSkipped: this.framesSkipped,
      bytes: size,
    };
  }
}
