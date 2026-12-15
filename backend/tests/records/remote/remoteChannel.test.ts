import { describe, expect, it, vi } from 'vitest';
import { RemoteFrameSender, encodeRemoteFrame } from '../../../src/modules/records/infra/remote/RemoteFrameSender';
import { authenticateRemoteChannel } from '../../../src/modules/records/infra/remote/RemoteSessionWsGateway';
import { RemoteSessionController } from '../../../src/modules/records/infra/remote/RemoteSessionController';
import { authenticateAccessToken } from '../../../src/shared/infra/authenticateAccessToken';
import { InsufficientCaptureCreditsError } from '../../../src/modules/records/domain/ICreditWallet';
import { WrongIntegrityLevelError } from '../../../src/modules/records/domain/IntegrityLevel';
import { RemoteSessionLimitError } from '../../../src/modules/records/domain/remote/RemoteSessionErrors';
import { RemoteFrame } from '../../../src/modules/records/domain/remote/RemoteTypes';

/** D117: canal da tela remota (quadros, autenticação) e rotas REST. */

const frame = (n: number): RemoteFrame => ({ jpeg: Buffer.from(`jpeg-${n}`), cssWidth: 1280, cssHeight: 720, capturedAtMs: n });

function fakeSocket() {
  return { bufferedAmount: 0, open: true, sent: [] as Buffer[], isOpen() { return this.open; }, send(d: Buffer) { this.sent.push(d); } };
}

function manualTimers() {
  const queue: Array<() => void> = [];
  return {
    queue,
    setTimeout: (fn: () => void) => (queue.push(fn), queue.length),
    clearTimeout: () => queue.splice(0),
    runAll() {
      const fns = queue.splice(0);
      fns.forEach((fn) => fn());
    },
  };
}

const headerOf = (payload: Buffer) => JSON.parse(payload.subarray(4, 4 + payload.readUInt32BE(0)).toString());

describe('RemoteFrameSender (D117: reenviar o último quadro quando o buffer esvaziar)', () => {
  it('codifica [tamanho][cabeçalho JSON][JPEG]', () => {
    const payload = encodeRemoteFrame(frame(7), 3, 1000);
    expect(headerOf(payload)).toEqual({ seq: 3, w: 1280, h: 720, capturedAtMs: 7, sentAtMs: 1000 });
    expect(payload.subarray(4 + payload.readUInt32BE(0)).toString()).toBe('jpeg-7');
  });

  it('com o buffer cheio, guarda só o mais recente e o manda quando esvaziar', () => {
    const socket = fakeSocket();
    const timers = manualTimers();
    const sender = new RemoteFrameSender(socket, 100, 50, timers);
    sender.push(frame(1));
    expect(socket.sent).toHaveLength(1);

    socket.bufferedAmount = 500;
    sender.push(frame(2));
    sender.push(frame(3));
    expect(socket.sent).toHaveLength(1);
    expect(sender.replaced).toBe(1);

    timers.runAll(); // ainda cheio: tenta de novo depois
    expect(socket.sent).toHaveLength(1);
    socket.bufferedAmount = 0;
    timers.runAll();
    expect(socket.sent).toHaveLength(2);
    expect(socket.sent[1].toString()).toContain('jpeg-3');
    timers.runAll();
    expect(socket.sent).toHaveLength(2); // nada pendente
  });

  it('canal fechado: não manda nada e descarta o pendente', () => {
    const socket = fakeSocket();
    const timers = manualTimers();
    const sender = new RemoteFrameSender(socket, 100, 50, timers);
    socket.bufferedAmount = 500;
    sender.push(frame(1));
    socket.open = false;
    socket.bufferedAmount = 0;
    timers.runAll();
    expect(socket.sent).toHaveLength(0);
  });
});

describe('autenticação compartilhada do token (D117)', () => {
  const verifier = (ok: boolean) => ({
    verifyToken: vi.fn(() => (ok ? { userId: 'ana', organizationId: 'org-1', jti: 'j', expiresAt: new Date() } : null)),
  });
  const revocation = (result: any) => ({ checkSession: vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  }) });

  it('inválido, revogado, lista fora do ar e válido', async () => {
    expect(await authenticateAccessToken(verifier(false) as any, revocation({}) as any, 't')).toEqual({ ok: false, reason: 'invalid' });
    expect(await authenticateAccessToken(verifier(true) as any, revocation({ revoked: true }) as any, 't')).toEqual({
      ok: false,
      reason: 'revoked',
    });
    const down = await authenticateAccessToken(verifier(true) as any, revocation(new Error('pg fora')) as any, 't');
    expect(down).toMatchObject({ ok: false, reason: 'unavailable' });
    const ok = await authenticateAccessToken(verifier(true) as any, revocation({ revoked: false, organizationRole: 'MEMBER' }) as any, 't');
    expect(ok).toMatchObject({ ok: true, user: { userId: 'ana', organizationId: 'org-1', organizationRole: 'MEMBER' } });
  });

  it('o canal exige papel que permite capturar; logout (revogado) não entra', async () => {
    const asRole = (organizationRole: any) =>
      authenticateRemoteChannel(verifier(true) as any, revocation({ revoked: false, organizationRole }) as any, 't');
    expect(await asRole('ADMIN')).toEqual({ userId: 'ana', organizationId: 'org-1' });
    expect(await asRole('VIEWER')).toBeNull();
    expect(await asRole(null)).toBeNull();
    expect(await authenticateRemoteChannel(verifier(true) as any, revocation({ revoked: true }) as any, 't')).toBeNull();
    expect(await authenticateRemoteChannel(verifier(true) as any, revocation({}) as any, 42)).toBeNull();
  });
});

describe('RemoteSessionController (D117)', () => {
  function fakeRes() {
    const res: any = { statusCode: 200 };
    res.status = (code: number) => ((res.statusCode = code), res);
    res.json = (body: unknown) => ((res.body = body), res);
    return res;
  }
  const req = (body: unknown = {}) => ({ body, user: { userId: 'ana', organizationId: 'org-1' } }) as any;
  const failing = (err: Error) => ({ execute: async () => { throw err; } }) as any;

  it('abrir exige recordId e devolve o tempo máximo da gravação', async () => {
    const open = { execute: vi.fn(async () => ({ sessionId: 's1', recordId: 'reg-1' })) } as any;
    const ctrl = new RemoteSessionController(open, {} as any, {} as any, {} as any, 120_000);
    const missing = fakeRes();
    await ctrl.open(req({}), missing);
    expect(missing.statusCode).toBe(400);
    const ok = fakeRes();
    await ctrl.open(req({ recordId: 'reg-1' }), ok);
    expect(ok.statusCode).toBe(201);
    expect(ok.body).toMatchObject({ sessionId: 's1', maxRecordingMs: 120_000 });
    expect(open.execute).toHaveBeenCalledWith({ userId: 'ana', organizationId: 'org-1', recordId: 'reg-1' });
  });

  it('Parar devolve o registro, sem caminho de arquivo; erros viram 402, 400, 429 e 500 genérico', async () => {
    const complete = {
      execute: async () => ({
        id: 'reg-1',
        status: 'COMPLETED',
        filePath: '/app/storage/evidence_reg-1.webm',
        metadata: { manifest: { filePath: '/app/storage/manifest_reg-1.json', sha256: 'abc' } },
      }),
    } as any;
    const ok = fakeRes();
    await new RemoteSessionController({} as any, {} as any, {} as any, complete, 1).stop(req(), ok);
    expect(ok.body.record).toEqual({ id: 'reg-1', status: 'COMPLETED', metadata: { manifest: { sha256: 'abc' } } });
    expect(JSON.stringify(ok.body)).not.toMatch(/filePath|\/app\/storage/);

    const cases: Array<[Error, number]> = [
      [new InsufficientCaptureCreditsError(1, 0), 402],
      [new WrongIntegrityLevelError('VIDEO', 'LOW', 'x'), 400],
      [new RemoteSessionLimitError(3), 429],
      [new Error('detalhe interno /tmp/x'), 500],
    ];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [err, status] of cases) {
      const res = fakeRes();
      await new RemoteSessionController({} as any, {} as any, failing(err), {} as any, 1).start(req(), res);
      expect(res.statusCode).toBe(status);
      if (status === 500) expect(res.body.error).not.toContain('/tmp');
    }
    vi.restoreAllMocks();
  });
});
