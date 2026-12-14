import { describe, expect, it } from 'vitest';
import { decideKey, mapPointToRemote, modifiersOf, wheelDeltaInPixels, KeyLike } from '../src/spike/remoteInput';
import { decodeRemoteFrame } from '../src/spike/remoteFrameCodec';
import { percentile, RemoteMetrics } from '../src/spike/remoteMetrics';

const key = (k: Partial<KeyLike> & { key: string }): KeyLike => ({
  code: '', keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...k,
});

describe('teclado do navegador remoto (spike D01)', () => {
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

describe('quadro binário e métricas', () => {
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

  it('percentis', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([...Array(100)].map((_, i) => i + 1), 95)).toBe(95);
  });

  it('mede da primeira ação até o próximo quadro e ignora quadros sem ação', () => {
    let now = 0;
    const m = new RemoteMetrics(() => now);
    expect(m.frameReceived(1000)).toBeNull();
    m.actionSent('clique');
    now += 50;
    m.actionSent('clique'); // segunda ação antes do quadro não reinicia a contagem
    now += 70;
    expect(m.frameReceived(1000)).toBe(120);
    m.actionSent('tecla');
    now += 5000; // sem quadro em resposta: descartada
    expect(m.frameReceived(1000)).toBeNull();
    expect(m.snapshot()).toMatchObject({ samples: 1, medianMs: 120 });
  });
});
