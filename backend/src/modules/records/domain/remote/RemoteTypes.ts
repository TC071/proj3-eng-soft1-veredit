/**
 * Navegador remoto (D01, D117): tipos trocados entre a tela do usuário e o navegador que roda no
 * servidor. Só dados, sem comportamento.
 */

/** Quadro da tela remota: um JPEG mais as medidas da página em pixels CSS. */
export interface RemoteFrame {
  jpeg: Buffer;
  /** Largura e altura da área visível da página remota, em pixels CSS (para converter coordenadas). */
  cssWidth: number;
  cssHeight: number;
  /** Quando o navegador gerou o quadro (ms desde a época, relógio do servidor). */
  capturedAtMs: number;
}

export type RemoteMouseButton = 'none' | 'left' | 'middle' | 'right';

/** Teclas modificadoras, no mesmo formato de bits do CDP: Alt=1, Ctrl=2, Meta=4, Shift=8. */
export type RemoteModifiers = number;

export type RemoteInputEvent =
  | {
      type: 'mouse';
      action: 'down' | 'up' | 'move';
      /** Coordenadas em pixels CSS da página remota. */
      x: number;
      y: number;
      button: RemoteMouseButton;
      clickCount: number;
      modifiers: RemoteModifiers;
    }
  | { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number; modifiers: RemoteModifiers }
  | {
      type: 'key';
      action: 'down' | 'up';
      /** KeyboardEvent.key (ex.: "a", "ç", "Enter"). */
      key: string;
      /** KeyboardEvent.code (ex.: "KeyA", "Semicolon"). */
      code: string;
      /** Código virtual do Windows (keyCode), que o Chromium usa para teclas de comando. */
      keyCode: number;
      /** Texto que a tecla insere (só teclas imprimíveis, sem Ctrl/Meta). */
      text?: string;
      modifiers: RemoteModifiers;
    }
  /** Texto colado (Ctrl+V) ou vindo de composição: entra de uma vez, sem eventos de tecla. */
  | { type: 'text'; text: string }
  | { type: 'navigate'; url: string }
  | { type: 'back' }
  | { type: 'reload' };

export type RemoteInputType = RemoteInputEvent['type'];

/** Endereço visitado durante a sessão, com o horário (relógio do servidor). */
export interface RemoteVisitedUrl {
  url: string;
  atUtc: string;
}

/**
 * Resposta da página principal na primeira navegação da sessão (o endereço do registro), vista pelo
 * próprio navegador do servidor. Os cabeçalhos vão sem `set-cookie` (sessão do site, D117).
 */
export interface RemoteMainResponse {
  url: string;
  httpStatus?: number;
  httpStatusText?: string;
  responseHeaders: Record<string, string>;
  /** IP do servidor de destino, quando o navegador informa. */
  serverIp?: string;
}

/**
 * D117: o que sai de uma gravação no servidor: o WebM em memória (no máximo ~26 MB em 2 min,
 * medido no spike) e o que o servidor testemunhou. O arquivo temporário já foi apagado.
 */
export interface RemoteRecording {
  video: Buffer;
  mimeType: 'video/webm';
  startedAtUtc: string;
  stoppedAtUtc: string;
  durationMs: number;
  /** A gravação parou sozinha no tempo máximo. */
  reachedMaxDuration: boolean;
  /** Endereço aberto no início da gravação e os visitados durante ela, com horário do servidor. */
  visitedUrls: RemoteVisitedUrl[];
  /** Resposta da primeira navegação da sessão (o endereço do registro), se houve. */
  initialResponse?: RemoteMainResponse;
  userAgent: string;
  viewport: { width: number; height: number };
  /** Quadros escritos no vídeo (inclui repetições do último quadro para manter o ritmo). */
  framesWritten: number;
  /** Quadros diferentes recebidos do navegador durante a gravação. */
  framesReceived: number;
}
