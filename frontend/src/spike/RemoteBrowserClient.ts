import { decodeRemoteFrame, RemoteFrameHeader } from './remoteFrameCodec';

export type RemoteNotice =
  | { type: 'navigated'; url: string; atUtc: string }
  | { type: 'blocked'; message: string }
  | { type: 'closed'; reason: string };

export interface RemoteClientHandlers {
  onReady(info: { sessionId: string; viewport: { width: number; height: number }; url: string }): void;
  onFrame(header: RemoteFrameHeader, jpeg: Blob, bytes: number): void;
  onNotice(notice: RemoteNotice): void;
  onPong(rttMs: number): void;
  onClose(code: number, reason: string): void;
}

/** Endereço do canal: o mesmo host da API, trocando http(s) por ws(s). */
export function remoteSocketUrl(apiBaseUrl: string): string {
  return `${apiBaseUrl.replace(/^http/, 'ws')}/remote-sessions/ws`;
}

/**
 * Spike D01: canal WebSocket com o navegador remoto. O token vai na primeira mensagem,
 * nunca na URL. S: só fala o protocolo; a tela decide o que mostrar.
 */
export class RemoteBrowserClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;

  constructor(private readonly url: string, private readonly handlers: RemoteClientHandlers) {}

  connect(token: string): void {
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
      this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: performance.now() }), 2000);
    };
    ws.onmessage = (message) => {
      if (message.data instanceof ArrayBuffer) {
        const decoded = decodeRemoteFrame(message.data);
        if (decoded) {
          this.handlers.onFrame(decoded.header, new Blob([decoded.jpeg], { type: 'image/jpeg' }), message.data.byteLength);
        }
        return;
      }
      let data: any;
      try {
        data = JSON.parse(message.data);
      } catch {
        return;
      }
      if (data.type === 'ready') this.handlers.onReady(data);
      else if (data.type === 'notice') this.handlers.onNotice(data.notice);
      else if (data.type === 'pong') this.handlers.onPong(performance.now() - data.t);
    };
    ws.onclose = (event) => {
      this.stopPing();
      this.handlers.onClose(event.code, event.reason);
    };
  }

  send(message: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.stopPing();
    this.ws?.close();
    this.ws = null;
  }

  private stopPing(): void {
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}
