import { IncomingMessage, Server } from 'node:http';
import { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, RawData } from 'ws';
import { IAuthTokenVerifier } from '../../../identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from '../../../identity/domain/ITokenRevocationList';
import { can } from '../../../identity/domain/Permissions';
import { authenticateAccessToken } from '../../../../shared/infra/authenticateAccessToken';
import { RecordActor } from '../../domain/RecordActor';
import { RemoteInputEvent } from '../../domain/remote/RemoteTypes';
import { RemoteScreenNotice } from '../../domain/remote/IRemoteScreen';
import { AttachRemoteScreenUseCase } from '../../usecases/remote/AttachRemoteScreenUseCase';
import { CloseRemoteSessionUseCase } from '../../usecases/remote/CloseRemoteSessionUseCase';
import { RelayRemoteInputUseCase } from '../../usecases/remote/RelayRemoteInputUseCase';
import { parseRemoteInputEvent } from './cdpInput';
import { RemoteFrameSender } from './RemoteFrameSender';

export const REMOTE_WS_PATH = '/api/remote-sessions/ws';
const AUTH_TIMEOUT_MS = 5_000;
/** Acima disso no buffer de saída, o quadro espera (só o mais recente) até o buffer esvaziar. */
const MAX_BUFFERED_BYTES = 1_500_000;
/** Fila de entrada: movimentos de mouse são descartados quando ela passa disso. */
const MAX_PENDING_INPUT = 20;

/** Códigos de fechamento do canal (a tela mostra a mensagem certa para cada um). */
export const WS_CLOSE = {
  unauthorized: 4401,
  notFound: 4404,
  sessionEnded: 4000,
} as const;

/** Confere o token do canal: mesma regra do `authMiddleware` (D117) e papel que permite capturar. */
export async function authenticateRemoteChannel(
  tokenVerifier: IAuthTokenVerifier,
  revocationList: ITokenRevocationList,
  token: unknown
): Promise<RecordActor | null> {
  if (typeof token !== 'string') return null;
  const check = await authenticateAccessToken(tokenVerifier, revocationList, token);
  if (!check.ok || !can(check.user.organizationRole, 'records:capture')) return null;
  return { userId: check.user.userId, organizationId: check.user.organizationId };
}

/**
 * D01, D117: canal WebSocket da tela remota, ligado ao `upgrade` do servidor HTTP.
 * O token vem na primeira mensagem, nunca na URL (não vai para log), e é conferido de novo a cada
 * `recheckMs`: logout, troca de organização (o token antigo é revogado) ou perda do papel fecham o
 * canal e destroem a sessão (uma gravação em andamento é descartada, com estorno).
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
    private readonly relayInput: RelayRemoteInputUseCase,
    private readonly closeSession: CloseRemoteSessionUseCase,
    private readonly recheckMs = 30_000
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
    const authTimer = setTimeout(() => ws.close(WS_CLOSE.unauthorized, 'autenticação não recebida'), AUTH_TIMEOUT_MS);
    ws.once('message', async (data: RawData, isBinary: boolean) => {
      clearTimeout(authTimer);
      const token = isBinary ? null : readAuthToken(data);
      const actor = await authenticateRemoteChannel(this.tokenVerifier, this.revocationList, token);
      if (!actor || typeof token !== 'string') {
        ws.close(WS_CLOSE.unauthorized, 'sessão inválida');
        return;
      }
      try {
        this.bind(ws, actor, token);
      } catch (err: any) {
        ws.close(WS_CLOSE.notFound, err?.name === 'RemoteSessionNotFoundError' ? 'nenhuma sessão aberta' : 'erro');
      }
    });
  }

  private bind(ws: WebSocket, actor: RecordActor, token: string): void {
    const { sessionId, recordId, screen, viewport, recording } = this.attachScreen.execute(actor);
    const counters: Record<string, number> = {};

    const sendJson = (payload: unknown) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };
    sendJson({ type: 'ready', sessionId, recordId, viewport, url: screen.currentUrl(), recording });

    const frames = new RemoteFrameSender(
      {
        get bufferedAmount() {
          return ws.bufferedAmount;
        },
        isOpen: () => ws.readyState === WebSocket.OPEN,
        send: (data) => ws.send(data, { binary: true }),
      },
      MAX_BUFFERED_BYTES
    );
    const offFrame = screen.onFrame((frame) => frames.push(frame));
    const offNotice = screen.onNotice((notice: RemoteScreenNotice) => {
      sendJson({ type: 'notice', notice });
      if (notice.type === 'closed') ws.close(WS_CLOSE.sessionEnded, 'sessão encerrada');
    });

    // D117: a sessão do Veridit é conferida de novo enquanto o canal estiver aberto
    const recheck = setInterval(async () => {
      const current = await authenticateRemoteChannel(this.tokenVerifier, this.revocationList, token).catch(() => null);
      if (current && current.organizationId === actor.organizationId) return;
      sendJson({ type: 'notice', notice: { type: 'closed', reason: 'sua sessão no Veridit terminou' } });
      ws.close(WS_CLOSE.unauthorized, 'sessão encerrada');
      await this.closeSession.execute({ ...actor, reason: 'sessão do Veridit encerrada' }).catch(() => {});
    }, this.recheckMs);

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
        .then(() => this.relayInput.execute({ ...actor, event }))
        .catch((err: any) => {
          if (err?.name === 'TargetUrlNotAllowedError') sendJson({ type: 'notice', notice: { type: 'blocked', message: err.message } });
          else if (err?.name === 'RemoteSessionNotFoundError') ws.close(WS_CLOSE.notFound, 'nenhuma sessão aberta');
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
      clearInterval(recheck);
      frames.dispose();
      offFrame();
      offNotice();
      console.log(
        `[remote-ws] canal da sessão ${sessionId.slice(0, 8)} fechado: entrada ${JSON.stringify(counters)}, ` +
          `quadros ${frames.sent} enviados / ${frames.replaced} substituídos, ${Math.round(frames.bytes / 1024)} KiB`
      );
    });
  }
}

function readAuthToken(data: RawData): string | null {
  try {
    const message = JSON.parse(data.toString());
    return message?.type === 'auth' && typeof message.token === 'string' ? message.token : null;
  } catch {
    return null;
  }
}
