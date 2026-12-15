import { describe, expect, it } from 'vitest';
import { decideKey, mapPointToRemote, modifiersOf, wheelDeltaInPixels, KeyLike } from '../src/remote/remoteInput';
import { decodeRemoteFrame } from '../src/remote/remoteFrameCodec';
import { parseServerMessage, RemoteBrowserClient, remoteSocketUrl, SocketLike } from '../src/remote/RemoteBrowserClient';

const key = (k: Partial<KeyLike> & { key: string }): KeyLike => ({
  code: '', keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...k,
});

describe('teclado do navegador remoto (D01, D117)', () => {
  it('ç, ã, é, ô, à saem como texto', () => {
    for (const ch of ['ç', 'ã', 'é', 'ô', 'à']) {
      const d = decideKey(key({ key: ch, code: 'KeyX' }), 'down');
      expect(d).toMatchObject({ kind: 'send', message: { key: ch, text: ch, modifiers: 0 } });
    }
  });

  it('tecla morta e composição ficam locais (o acento composto chega depois)', () => {
    expect(decideKey(key({ key: 'Dead', code: 'Quote' }), 'down')).toEqual({ kind: 'local' });
    expect(decideKey(key({ key: 'a', isComposing: true }), 'down')).toEqual({ kind: 'local' });
  });

  it('Shift mantém o texto em maiúscula e marca o modificador', () => {
    expect(decideKey(key({ key: 'A', code: 'KeyA', shiftKey: true }), 'down')).toMatchObject({
      message: { text: 'A', modifiers: 8 },
    });
  });

  it('Enter, Tab e Backspace vão como comando, sem texto', () => {
    for (const [k, code] of [['Enter', 13], ['Tab', 9], ['Backspace', 8]] as const) {
      const d = decideKey(key({ key: k, code: k, keyCode: code }), 'down');
      expect(d.kind).toBe('send');
      if (d.kind === 'send') {
        expect(d.message.text).toBeUndefined();
        expect(d.message.keyCode).toBe(code);
      }
    }
  });

  it('Ctrl+V fica local (vira o evento paste); Ctrl+A vai como atalho sem texto', () => {
    expect(decideKey(key({ key: 'v', ctrlKey: true }), 'down')).toEqual({ kind: 'local' });
    expect(decideKey(key({ key: 'a', ctrlKey: true, keyCode: 65 }), 'down')).toMatchObject({
      kind: 'send',
      message: { modifiers: 2 },
    });
    const ctrlA = decideKey(key({ key: 'a', ctrlKey: true }), 'down');
    expect(ctrlA.kind === 'send' && ctrlA.message.text).toBeFalsy();
  });

  it('AltGr (Ctrl+Alt no Windows) produz o caractere sem virar atalho', () => {
    expect(decideKey(key({ key: '/', ctrlKey: true, altKey: true }), 'down')).toMatchObject({
      message: { text: '/', modifiers: 0 },
    });
  });

  it('keyup nunca leva texto', () => {
    const d = decideKey(key({ key: 'ç' }), 'up');
    expect(d.kind === 'send' && d.message.text).toBeUndefined();
  });

  it('modificadores no formato do CDP', () => {
    expect(modifiersOf({ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true })).toBe(15);
  });
});

describe('coordenadas e rolagem', () => {
  const rect = { left: 100, top: 50, width: 640, height: 360 };
  it('converte do canvas reduzido para a página remota', () => {
    expect(mapPointToRemote(100, 50, rect, 1280, 720)).toEqual({ x: 0, y: 0 });
    expect(mapPointToRemote(420, 230, rect, 1280, 720)).toEqual({ x: 640, y: 360 });
  });
  it('limita aos cantos da página', () => {
    expect(mapPointToRemote(2000, -10, rect, 1280, 720)).toEqual({ x: 1279, y: 0 });
  });
  it('converte linhas e páginas para pixels e limita o salto', () => {
    expect(wheelDeltaInPixels(3, 1, 720)).toBe(120);
    expect(wheelDeltaInPixels(1, 2, 720)).toBe(720);
    expect(wheelDeltaInPixels(-99999, 0, 720)).toBe(-2000);
  });
});

describe('quadro binário', () => {
  it('decodifica cabeçalho + JPEG', () => {
    const header = new TextEncoder().encode(JSON.stringify({ seq: 7, w: 1280, h: 720, capturedAtMs: 1, sentAtMs: 2 }));
    const buf = new ArrayBuffer(4 + header.length + 3);
    new DataView(buf).setUint32(0, header.length, false);
    new Uint8Array(buf, 4).set(header);
    new Uint8Array(buf, 4 + header.length).set([0xff, 0xd8, 0xff]);
    const decoded = decodeRemoteFrame(buf);
    expect(decoded?.header.seq).toBe(7);
    expect([...decoded!.jpeg]).toEqual([0xff, 0xd8, 0xff]);
    expect(decodeRemoteFrame(new ArrayBuffer(2))).toBeNull();
  });
});

/** Dublê do WebSocket do navegador (sem jsdom, D104). */
class FakeSocket implements SocketLike {
  binaryType = 'blob';
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
}

function clientWith() {
  const sockets: FakeSocket[] = [];
  const intervals: Array<() => void> = [];
  const events: string[] = [];
  const client = new RemoteBrowserClient(
    'ws://api/remote-sessions/ws',
    {
      onReady: (info) => events.push(`ready:${info.recordId}:${info.recording}`),
      onFrame: (header) => events.push(`frame:${header.seq}`),
      onNotice: (notice) => events.push(`notice:${notice.type}`),
      onClose: (code) => events.push(`close:${code}`),
    },
    {
      createSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      setInterval: (fn) => intervals.push(fn),
      clearInterval: () => intervals.splice(0),
    }
  );
  return { client, sockets, intervals, events };
}

describe('cliente do canal do navegador remoto (D117)', () => {
  it('endereço do canal a partir da API', () => {
    expect(remoteSocketUrl('https://veridit.app/api')).toBe('wss://veridit.app/api/remote-sessions/ws');
    expect(remoteSocketUrl('http://localhost:8300/api')).toBe('ws://localhost:8300/api/remote-sessions/ws');
  });

  it('token só na primeira mensagem (nunca na URL) e ping periódico', () => {
    const { client, sockets, intervals } = clientWith();
    client.connect('tok-123');
    expect(sockets[0].url).not.toContain('tok-123');
    expect(sockets[0].binaryType).toBe('arraybuffer');
    sockets[0].open();
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ type: 'auth', token: 'tok-123' });
    intervals[0]();
    expect(JSON.parse(sockets[0].sent[1]).type).toBe('ping');
  });

  it('entrega ready, aviso de tempo máximo e quadros; ignora o que não é do protocolo', () => {
    const { client, sockets, events } = clientWith();
    client.connect('t');
    sockets[0].open();
    sockets[0].onmessage!({ data: JSON.stringify({ type: 'ready', sessionId: 's', recordId: 'reg-1', viewport: { width: 1, height: 1 }, url: 'u', recording: true }) });
    sockets[0].onmessage!({ data: JSON.stringify({ type: 'notice', notice: { type: 'recording-limit', maxDurationMs: 120000 } }) });
    sockets[0].onmessage!({ data: 'não é json' });
    sockets[0].onmessage!({ data: JSON.stringify({ type: 'pong', t: 1 }) });
    const header = new TextEncoder().encode(JSON.stringify({ seq: 9, w: 10, h: 10, capturedAtMs: 0, sentAtMs: 0 }));
    const buffer = new ArrayBuffer(4 + header.length + 2);
    new DataView(buffer).setUint32(0, header.length);
    new Uint8Array(buffer, 4).set(header);
    sockets[0].onmessage!({ data: buffer });
    expect(events).toEqual(['ready:reg-1:true', 'notice:recording-limit', 'frame:9']);
  });

  it('fechamento pelo servidor avisa o painel; fechamento pedido pelo painel não', () => {
    const { client, sockets, events, intervals } = clientWith();
    client.connect('t');
    sockets[0].open();
    sockets[0].onclose!({ code: 4401, reason: 'sessão encerrada' });
    expect(events).toEqual(['close:4401']);
    expect(intervals).toHaveLength(0);
    client.connect('t');
    sockets[1].open();
    client.close();
    expect(sockets[1].closed).toBe(true);
    expect(events).toEqual(['close:4401']);
    client.send({ type: 'back' });
    expect(sockets[1].sent).toHaveLength(1); // só o auth
  });

  it('parseServerMessage tolera campos ausentes', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'ready', sessionId: 's' }))).toMatchObject({
      type: 'ready',
      info: { recordId: '', recording: false, viewport: { width: 1280, height: 720 } },
    });
    expect(parseServerMessage(JSON.stringify({ type: 'notice' }))).toBeNull();
  });
});
