import { RemoteInputEvent, RemoteMouseButton } from '../../domain/remote/RemoteTypes';

/**
 * Spike D01: conversão pura dos eventos da tela do usuário para os parâmetros do CDP
 * (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Input.insertText`).
 * Funções puras, sem Puppeteer, para teste unitário (S: só traduz).
 */

const BUTTON_BITS: Record<RemoteMouseButton, number> = { none: 0, left: 1, right: 2, middle: 4 };

export type CdpCommand =
  | { method: 'Input.dispatchMouseEvent'; params: Record<string, unknown> }
  | { method: 'Input.dispatchKeyEvent'; params: Record<string, unknown> }
  | { method: 'Input.insertText'; params: { text: string } };

/** Texto que o Chromium espera em teclas de comando que inserem algo (Puppeteer USKeyboardLayout). */
const COMMAND_KEY_TEXT: Record<string, string> = { Enter: '\r' };

export function toCdpCommand(event: RemoteInputEvent): CdpCommand | null {
  switch (event.type) {
    case 'mouse':
      return {
        method: 'Input.dispatchMouseEvent',
        params: {
          type: event.action === 'down' ? 'mousePressed' : event.action === 'up' ? 'mouseReleased' : 'mouseMoved',
          x: event.x,
          y: event.y,
          button: event.button,
          // Botões pressionados durante o evento (no "up", o botão já foi solto)
          buttons: event.action === 'up' ? 0 : BUTTON_BITS[event.button],
          clickCount: event.clickCount,
          modifiers: event.modifiers,
        },
      };
    case 'wheel':
      return {
        method: 'Input.dispatchMouseEvent',
        params: { type: 'mouseWheel', x: event.x, y: event.y, deltaX: event.deltaX, deltaY: event.deltaY, modifiers: event.modifiers },
      };
    case 'key': {
      const base = {
        key: event.key,
        code: event.code,
        windowsVirtualKeyCode: event.keyCode,
        nativeVirtualKeyCode: event.keyCode,
        modifiers: event.modifiers,
      };
      if (event.action === 'up') return { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', ...base } };
      const text = event.text ?? COMMAND_KEY_TEXT[event.key];
      if (text) {
        return { method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', ...base, text, unmodifiedText: text } };
      }
      return { method: 'Input.dispatchKeyEvent', params: { type: 'rawKeyDown', ...base } };
    }
    case 'text':
      return { method: 'Input.insertText', params: { text: event.text } };
    default:
      return null; // navegação não é comando de entrada
  }
}

// ---------------------------------------------------------------------------------------------
// Leitura das mensagens do WebSocket (dados não confiáveis)
// ---------------------------------------------------------------------------------------------

const MAX_TEXT = 10_000;
const MAX_COORD = 20_000;
const MAX_DELTA = 10_000;

function num(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

const BUTTONS = new Set(['none', 'left', 'middle', 'right']);

/** Valida uma mensagem de entrada vinda do cliente. Devolve null se o formato não confere. */
export function parseRemoteInputEvent(raw: unknown): RemoteInputEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const modifiers = m.modifiers === undefined ? 0 : num(m.modifiers, 0, 15);
  switch (m.type) {
    case 'mouse': {
      const x = num(m.x, 0, MAX_COORD);
      const y = num(m.y, 0, MAX_COORD);
      const clickCount = m.clickCount === undefined ? 0 : num(m.clickCount, 0, 3);
      const action = m.action;
      const button = m.button ?? 'none';
      if (x === null || y === null || clickCount === null || modifiers === null) return null;
      if (action !== 'down' && action !== 'up' && action !== 'move') return null;
      if (typeof button !== 'string' || !BUTTONS.has(button)) return null;
      return { type: 'mouse', action, x, y, button: button as RemoteMouseButton, clickCount, modifiers };
    }
    case 'wheel': {
      const x = num(m.x, 0, MAX_COORD);
      const y = num(m.y, 0, MAX_COORD);
      const deltaX = num(m.deltaX ?? 0, -MAX_DELTA, MAX_DELTA);
      const deltaY = num(m.deltaY ?? 0, -MAX_DELTA, MAX_DELTA);
      if (x === null || y === null || deltaX === null || deltaY === null || modifiers === null) return null;
      return { type: 'wheel', x, y, deltaX, deltaY, modifiers };
    }
    case 'key': {
      const key = str(m.key, 32);
      const code = str(m.code ?? '', 32);
      const keyCode = num(m.keyCode ?? 0, 0, 255);
      const text = m.text === undefined ? undefined : str(m.text, 4);
      if (key === null || code === null || keyCode === null || text === null || modifiers === null) return null;
      if (m.action !== 'down' && m.action !== 'up') return null;
      return { type: 'key', action: m.action, key, code, keyCode, ...(text ? { text } : {}), modifiers };
    }
    case 'text': {
      const text = str(m.text, MAX_TEXT);
      return text === null ? null : { type: 'text', text };
    }
    case 'navigate': {
      const url = str(m.url, 8192);
      return url === null ? null : { type: 'navigate', url: url.trim() };
    }
    case 'back':
      return { type: 'back' };
    case 'reload':
      return { type: 'reload' };
    default:
      return null;
  }
}
