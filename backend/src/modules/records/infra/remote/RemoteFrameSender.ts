import { RemoteFrame } from '../../domain/remote/RemoteTypes';

/** O que o enviador precisa do canal (o WebSocket real ou um dublê). */
export interface FrameSocket {
  readonly bufferedAmount: number;
  isOpen(): boolean;
  send(data: Buffer): void;
}

export interface FrameTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: FrameTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

/** Protocolo binário da tela (spike D01): `[uint32 tamanho do cabeçalho][cabeçalho JSON][JPEG]`. */
export function encodeRemoteFrame(frame: RemoteFrame, seq: number, sentAtMs = Date.now()): Buffer {
  const header = Buffer.from(
    JSON.stringify({ seq, w: frame.cssWidth, h: frame.cssHeight, capturedAtMs: frame.capturedAtMs, sentAtMs })
  );
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(header.length, 0);
  return Buffer.concat([prefix, header, frame.jpeg]);
}

/**
 * D117 (dívida do spike): com o buffer de saída do WebSocket cheio, o quadro não é enviado na hora,
 * mas o MAIS RECENTE fica guardado e sai assim que o buffer esvaziar. Sem isso, se a página parasse
 * exatamente num quadro descartado, a tela do usuário ficava com o quadro anterior.
 * - S: só decide quando mandar cada quadro. - L: o canal é uma interface (FrameSocket).
 */
export class RemoteFrameSender {
  private pending: RemoteFrame | null = null;
  private retry: unknown = null;
  private seq = 0;
  sent = 0;
  /** Quadros que nunca saíram porque um mais novo tomou o lugar enquanto o buffer estava cheio. */
  replaced = 0;
  bytes = 0;

  constructor(
    private readonly socket: FrameSocket,
    private readonly maxBufferedBytes: number,
    private readonly retryMs = 50,
    private readonly timers: FrameTimers = realTimers
  ) {}

  push(frame: RemoteFrame): void {
    if (!this.socket.isOpen()) return;
    if (this.socket.bufferedAmount <= this.maxBufferedBytes) {
      if (this.pending) this.replaced++;
      this.pending = null;
      this.write(frame);
      return;
    }
    if (this.pending) this.replaced++;
    this.pending = frame;
    this.scheduleRetry();
  }

  dispose(): void {
    if (this.retry !== null) this.timers.clearTimeout(this.retry);
    this.retry = null;
    this.pending = null;
  }

  private scheduleRetry(): void {
    if (this.retry !== null) return;
    this.retry = this.timers.setTimeout(() => {
      this.retry = null;
      if (!this.pending || !this.socket.isOpen()) {
        this.pending = null;
        return;
      }
      if (this.socket.bufferedAmount <= this.maxBufferedBytes) {
        const frame = this.pending;
        this.pending = null;
        this.write(frame);
      } else {
        this.scheduleRetry();
      }
    }, this.retryMs);
  }

  private write(frame: RemoteFrame): void {
    const payload = encodeRemoteFrame(frame, ++this.seq);
    this.bytes += payload.length;
    this.sent++;
    this.socket.send(payload);
  }
}
