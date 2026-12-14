/**
 * Spike D01: conversão pura dos eventos do navegador do usuário para as mensagens do canal
 * remoto. Sem React nem DOM real, para teste unitário (S: só traduz).
 */

export type RemoteMouseButton = 'none' | 'left' | 'middle' | 'right';

/** Mesmos bits do CDP: Alt=1, Ctrl=2, Meta=4, Shift=8. */
export function modifiersOf(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number {
  return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
}

export function mouseButtonOf(button: number): RemoteMouseButton {
  return button === 0 ? 'left' : button === 1 ? 'middle' : button === 2 ? 'right' : 'none';
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Converte um ponto da tela do usuário (clientX/clientY) para pixels CSS da página remota.
 * O canvas pode estar esticado ou encolhido; a proporção vem do tamanho remoto informado no quadro.
 */
export function mapPointToRemote(
  clientX: number,
  clientY: number,
  rect: RectLike,
  remoteWidth: number,
  remoteHeight: number
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const x = ((clientX - rect.left) / rect.width) * remoteWidth;
  const y = ((clientY - rect.top) / rect.height) * remoteHeight;
  return {
    x: Math.round(Math.min(Math.max(x, 0), remoteWidth - 1)),
    y: Math.round(Math.min(Math.max(y, 0), remoteHeight - 1)),
  };
}

/** Rolagem em pixels (deltaMode 1 = linhas, 2 = páginas), limitada para não pular a página toda. */
export function wheelDeltaInPixels(delta: number, deltaMode: number, pageHeight: number): number {
  const px = deltaMode === 1 ? delta * 40 : deltaMode === 2 ? delta * pageHeight : delta;
  return Math.max(-2000, Math.min(2000, Math.round(px)));
}

export interface KeyLike {
  key: string;
  code: string;
  keyCode: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}

export interface RemoteKeyMessage {
  type: 'key';
  action: 'down' | 'up';
  key: string;
  code: string;
  keyCode: number;
  text?: string;
  modifiers: number;
}

export type KeyDecision =
  /** Envia ao remoto e impede o efeito local. */
  | { kind: 'send'; message: RemoteKeyMessage }
  /** Deixa o navegador local tratar (ex.: Ctrl+V vira o evento "paste"; tecla morta compõe o acento). */
  | { kind: 'local' };

/**
 * Decide o que fazer com uma tecla.
 * - Tecla morta (acento no teclado ABNT2) e composição: ficam locais; o caractere composto
 *   (ex.: "ã") chega no keydown seguinte, com key de 1 caractere, e vai como texto.
 * - Ctrl/Cmd+V: local, para o evento "paste" mandar o texto da área de transferência.
 * - Imprimível sem Ctrl/Meta (ou com AltGr, que o Windows reporta como Ctrl+Alt): vai com texto.
 * - Resto (Enter, Tab, Backspace, setas, Ctrl+A...): vai sem texto, como comando.
 */
export function decideKey(e: KeyLike, action: 'down' | 'up'): KeyDecision {
  if (e.isComposing || e.key === 'Dead' || e.key === 'Process' || e.key === 'Unidentified') return { kind: 'local' };
  const command = e.ctrlKey || e.metaKey;
  if (command && !e.altKey && e.key.toLowerCase() === 'v') return { kind: 'local' };

  const altGr = e.ctrlKey && e.altKey;
  const printable = [...e.key].length === 1 && (!command || altGr);
  const message: RemoteKeyMessage = {
    type: 'key',
    action,
    key: e.key,
    code: e.code,
    keyCode: e.keyCode,
    // AltGr não deve chegar como Ctrl+Alt ao remoto (viraria atalho)
    modifiers: altGr && printable ? modifiersOf({ ...e, ctrlKey: false, altKey: false }) : modifiersOf(e),
  };
  if (printable && action === 'down') message.text = e.key;
  return { kind: 'send', message };
}
