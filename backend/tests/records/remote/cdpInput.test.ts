import { describe, expect, it } from 'vitest';
import { parseRemoteInputEvent, toCdpCommand } from '../../../src/modules/records/infra/remote/cdpInput';

describe('conversão de entrada para o CDP (spike D01)', () => {
  it('tecla imprimível vira keyDown com o texto (inclui ç e ã)', () => {
    for (const ch of ['ç', 'ã', 'é', 'A']) {
      const cmd = toCdpCommand({ type: 'key', action: 'down', key: ch, code: 'KeyX', keyCode: 0, text: ch, modifiers: 0 });
      expect(cmd).toEqual({
        method: 'Input.dispatchKeyEvent',
        params: expect.objectContaining({ type: 'keyDown', key: ch, text: ch, unmodifiedText: ch }),
      });
    }
  });

  it('tecla de comando sem texto vira rawKeyDown; Enter leva \\r', () => {
    expect(toCdpCommand({ type: 'key', action: 'down', key: 'Tab', code: 'Tab', keyCode: 9, modifiers: 0 })?.params).toMatchObject({
      type: 'rawKeyDown',
      windowsVirtualKeyCode: 9,
    });
    expect(toCdpCommand({ type: 'key', action: 'down', key: 'Enter', code: 'Enter', keyCode: 13, modifiers: 0 })?.params).toMatchObject({
      type: 'keyDown',
      text: '\r',
    });
    expect(toCdpCommand({ type: 'key', action: 'up', key: 'Enter', code: 'Enter', keyCode: 13, modifiers: 0 })?.params).toMatchObject({
      type: 'keyUp',
    });
  });

  it('mouse: pressionar, soltar e mover com botão', () => {
    expect(toCdpCommand({ type: 'mouse', action: 'down', x: 10, y: 20, button: 'left', clickCount: 1, modifiers: 0 })?.params).toMatchObject({
      type: 'mousePressed',
      buttons: 1,
      clickCount: 1,
    });
    expect(toCdpCommand({ type: 'mouse', action: 'up', x: 10, y: 20, button: 'left', clickCount: 1, modifiers: 0 })?.params).toMatchObject({
      type: 'mouseReleased',
      buttons: 0,
    });
    expect(toCdpCommand({ type: 'wheel', x: 1, y: 2, deltaX: 0, deltaY: 120, modifiers: 0 })?.params).toMatchObject({
      type: 'mouseWheel',
      deltaY: 120,
    });
  });

  it('texto colado vira Input.insertText; navegação não é comando de entrada', () => {
    expect(toCdpCommand({ type: 'text', text: 'olá, mundo' })).toEqual({ method: 'Input.insertText', params: { text: 'olá, mundo' } });
    expect(toCdpCommand({ type: 'back' })).toBeNull();
  });

  it('recusa mensagens fora do formato', () => {
    expect(parseRemoteInputEvent(null)).toBeNull();
    expect(parseRemoteInputEvent({ type: 'mouse', action: 'down', x: -1, y: 0 })).toBeNull();
    expect(parseRemoteInputEvent({ type: 'mouse', action: 'drag', x: 1, y: 1 })).toBeNull();
    expect(parseRemoteInputEvent({ type: 'key', action: 'down', key: 'x'.repeat(40) })).toBeNull();
    expect(parseRemoteInputEvent({ type: 'text', text: 'x'.repeat(10_001) })).toBeNull();
    expect(parseRemoteInputEvent({ type: 'shell', cmd: 'rm' })).toBeNull();
  });

  it('aceita mensagens válidas com padrões', () => {
    expect(parseRemoteInputEvent({ type: 'mouse', action: 'move', x: 5, y: 6 })).toEqual({
      type: 'mouse', action: 'move', x: 5, y: 6, button: 'none', clickCount: 0, modifiers: 0,
    });
    expect(parseRemoteInputEvent({ type: 'key', action: 'down', key: 'ç', code: 'Semicolon', keyCode: 186, text: 'ç' })).toMatchObject({
      key: 'ç', text: 'ç',
    });
    expect(parseRemoteInputEvent({ type: 'navigate', url: '  https://github.com  ' })).toEqual({ type: 'navigate', url: 'https://github.com' });
  });
});
