import { IncomingMessage, Server } from 'node:http';
import { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, RawData } from 'ws';
import { IAuthTokenVerifier } from '../../../identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from '../../../identity/domain/ITokenRevocationList';
import { can } from '../../../identity/domain/Permissions';
import { RemoteFrame, RemoteInputEvent } from '../../domain/remote/RemoteTypes';
import { RemoteScreenNotice } from '../../domain/remote/IRemoteScreen';
import { AttachRemoteScreenUseCase } from '../../usecases/remote/AttachRemoteScreenUseCase';
import { RelayRemoteInputUseCase } from '../../usecases/remote/RelayRemoteInputUseCase';
import { parseRemoteInputEvent } from './cdpInput';

export const REMOTE_WS_PATH = '/api/remote-sessions/ws';
const AUTH_TIMEOUT_MS = 5_000;
/** Acima disso no buffer de saída, o quadro é descartado (o próximo quadro traz a tela atual). */
const MAX_BUFFERED_BYTES = 1_500_000;
/** Fila de entrada: movimentos de mouse são descartados quando ela passa disso. */
const MAX_PENDING_INPUT = 20;

/**
 * Spike D01: canal WebSocket da tela remota, ligado ao `upgrade` do servidor HTTP.
 * Autentica com a mesma regra do authMiddleware (assinatura + lista de bloqueio + papel que
 * permite `records:capture`). O token vem na primeira mensagem, nunca na URL (não vai para log).
 * - S: só traduz mensagens do WebSocket em chamadas aos casos de uso e quadros em mensagens.
 * - D: a sessão chega pelos casos de uso; o gateway não conhece Puppeteer.
 * Log: só tipos de evento e contadores, nunca o conteúdo (teclas, texto, URLs).
 */
export class RemoteSessionWsGateway {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  constructor(
    private readonly tokenVerifier: IAuthTokenVerifier,
    private readonly revocationList: ITokenRevocationList,
    private readonly attachScreen: AttachRemoteScreenUseCase,
    private readonly relayInput: RelayRemoteInputUseCase
  ) {}

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const path = (req.url ?? '').split('?')[0];
      if (path !== REMOTE_WS_PATH) return; // outro upgrade: não é deste gateway
      this.wss.handleUpgrade(req, socket, head, (ws) => this.handleConnection(ws));
    });
  }

  close(): void {
    for (const client of this.wss.clients) client.close(1001, 'servidor encerrando');
    this.wss.close();
  }

  private handleConnection(ws: WebSocket): void {
    const authTimer = setTimeout(() => ws.close(4401, 'autenticação não recebida'), AUTH_TIMEOUT_MS);
    ws.once('message', async (data: RawData, isBinary: boolean) => {
      clearTimeout(authTimer);
      const ownerId = isBinary ? null : await this.authenticate(data);
      if (!ownerId) {
        ws.close(4401, 'sessão inválida');
        return;
      }
      try {
        this.bind(ws, ownerId);
      } catch (err: any) {
        ws.close(4404, err?.name === 'RemoteSessionNotFoundError' ? 'nenhuma sessão aberta' : 'erro');
      }
    });
  }

  private async authenticate(data: RawData): Promise<string | null> {
    let message: any;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return null;
    }
    if (message?.type !== 'auth' || typeof message.token !== 'string') return null;
    const token = this.tokenVerifier.verifyToken(message.token);
    if (!token) return null;
    try {
      const session = await this.revocationList.checkSession(token);
      if (session.revoked || !can(session.organizationRole, 'records:capture')) return null;
    } catch {
      return null; // na dúvida, não entra (mesma regra do authMiddleware)
    }
    return token.userId;
  }

  private bind(ws: WebSocket, ownerId: string): void {
    const { sessionId, screen, viewport } = this.attachScreen.execute({ ownerId });
    const counters: Record<string, number> = {};
    let framesSent = 0;
    let framesDropped = 0;
    let bytesSent = 0;
    let seq = 0;

    const sendJson = (payload: unknown) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };
    sendJson({ type: 'ready', sessionId, viewport, url: screen.currentUrl() });

    const offFrame = screen.onFrame((frame: RemoteFrame) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        framesDropped++;
        return;
      }
      const header = Buffer.from(
        JSON.stringify({ seq: ++seq, w: frame.cssWidth, h: frame.cssHeight, capturedAtMs: frame.capturedAtMs, sentAtMs: Date.now() })
      );
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32BE(header.length, 0);
      const payload = Buffer.concat([prefix, header, frame.jpeg]);
      bytesSent += payload.length;
      framesSent++;
      ws.send(payload, { binary: true });
    });
    const offNotice = screen.onNotice((notice: RemoteScreenNotice) => {
      sendJson({ type: 'notice', notice });
      if (notice.type === 'closed') ws.close(4000, 'sessão encerrada');
    });

    // Fila de entrada: um evento por vez, na ordem em que chegaram (teclas não podem se inverter)
    let queue: Promise<void> = Promise.resolve();
    let pending = 0;
    const enqueue = (event: RemoteInputEvent) => {
      if (event.type === 'mouse' && event.action === 'move' && pending > MAX_PENDING_INPUT) {
        counters.descartado = (counters.descartado ?? 0) + 1;
        return;
      }
      pending++;
      queue = queue
        .then(() => this.relayInput.execute({ ownerId, event }))
        .catch((err: any) => {
          if (err?.name === 'TargetUrlNotAllowedError') sendJson({ type: 'notice', notice: { type: 'blocked', message: err.message } });
          else if (err?.name === 'RemoteSessionNotFoundError') ws.close(4404, 'nenhuma sessão aberta');
          else counters.erro = (counters.erro ?? 0) + 1;
        })
        .finally(() => {
          pending--;
        });
    };

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) return;
      let raw: any;
      try {
        raw = JSON.parse(data.toString());
      } catch {
        counters.invalido = (counters.invalido ?? 0) + 1;
        return;
      }
      if (raw?.type === 'ping') {
        sendJson({ type: 'pong', t: typeof raw.t === 'number' ? raw.t : 0, serverMs: Date.now() });
        return;
      }
      const event = parseRemoteInputEvent(raw);
      if (!event) {
        counters.invalido = (counters.invalido ?? 0) + 1;
        return;
      }
      counters[event.type] = (counters[event.type] ?? 0) + 1;
      enqueue(event);
    });

    ws.on('close', () => {
      offFrame();
      offNotice();
      console.log(
        `[remote-ws] canal da sessão ${sessionId.slice(0, 8)} fechado: entrada ${JSON.stringify(counters)}, ` +
          `quadros ${framesSent} enviados / ${framesDropped} descartados, ${Math.round(bytesSent / 1024)} KiB`
      );
    });
  }
}
