/**
 * D116: qual combinação de tipo e nível de integridade a tela de nova captura oferece.
 * Função pura (S): junta o que o servidor oferece (`GET /records/capture-modes`) com o que este
 * navegador consegue fazer. Testada no Node, sem DOM (D104).
 */

export type CaptureType = 'SCREENSHOT' | 'VIDEO';
export type IntegrityLevel = 'HIGH' | 'LOW';

export const INTEGRITY_TEXTS: Record<IntegrityLevel, { title: string; badge: string; description: string }> = {
  HIGH: {
    title: 'Alta integridade',
    badge: 'Alta integridade',
    description:
      'O Veridit coleta a página pelo próprio servidor, com IP, cabeçalhos e horário dele. É a prova mais forte. Alguns sites bloqueiam esse acesso.',
  },
  LOW: {
    title: 'Baixa integridade',
    badge: 'Baixa integridade',
    description:
      'A coleta é feita pela janela do seu navegador. Funciona em qualquer site, inclusive com o seu login, mas data, endereço e conteúdo são declarados por você.',
  },
};

/** Uma combinação, como o servidor a descreve. */
export interface ServerCaptureMode {
  captureType: CaptureType;
  integrityLevel: IntegrityLevel;
  available: boolean;
  unavailableReason?: string;
}

/** O que o navegador do usuário consegue fazer. */
export interface BrowserCapabilities {
  /** `getDisplayMedia` existe (captura de quadro da tela). */
  displayCapture: boolean;
  /** `getDisplayMedia` + `MediaRecorder` com WebM (gravação local, D103). */
  screenRecording: boolean;
  /** Celular ou tablet: sem captura da tela pelo navegador. */
  mobile: boolean;
}

export interface CaptureOption {
  available: boolean;
  reason?: string;
}

export const MOBILE_REASON =
  'No celular o navegador não deixa capturar a tela. Use a alta integridade ou faça a coleta num computador.';
export const NO_DISPLAY_CAPTURE_REASON =
  'Seu navegador não permite capturar a tela. Use Chrome, Edge ou Firefox recentes num computador.';
export const NO_SCREEN_RECORDING_REASON = 'Seu navegador não suporta gravação local da tela. Use Chrome ou Edge recentes.';
const SERVER_UNKNOWN_REASON = 'Este servidor não informou esta opção.';

/** Celular/tablet pelo user agent (iPad novo se apresenta como Mac, mas tem toque). */
export function isMobileDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/**
 * Decide se a combinação pode ser escolhida. O motivo do servidor vence (opção desligada para
 * todos); depois vêm as limitações do navegador, só para a baixa integridade.
 * Sem a lista do servidor (backend antigo ou falha de rede), as opções de sempre ficam liberadas
 * (alta para tela, baixa para vídeo) e as novas ficam fechadas.
 */
export function decideCaptureOption(
  captureType: CaptureType,
  integrityLevel: IntegrityLevel,
  serverModes: ServerCaptureMode[] | null,
  browser: BrowserCapabilities
): CaptureOption {
  const fromServer = serverModes?.find((m) => m.captureType === captureType && m.integrityLevel === integrityLevel);
  if (serverModes && !fromServer) return { available: false, reason: SERVER_UNKNOWN_REASON };
  if (!serverModes) {
    const legacy = (captureType === 'SCREENSHOT' && integrityLevel === 'HIGH') || (captureType === 'VIDEO' && integrityLevel === 'LOW');
    if (!legacy) return { available: false, reason: SERVER_UNKNOWN_REASON };
  }
  if (fromServer && !fromServer.available) return { available: false, reason: fromServer.unavailableReason ?? SERVER_UNKNOWN_REASON };

  if (integrityLevel === 'LOW') {
    if (browser.mobile) return { available: false, reason: MOBILE_REASON };
    if (captureType === 'SCREENSHOT' && !browser.displayCapture) return { available: false, reason: NO_DISPLAY_CAPTURE_REASON };
    if (captureType === 'VIDEO' && !browser.screenRecording) return { available: false, reason: NO_SCREEN_RECORDING_REASON };
  }
  return { available: true };
}

/**
 * Nível padrão ao trocar de tipo: alta quando possível (D116); senão a baixa, se ela estiver
 * disponível; senão a alta mesmo (o botão de iniciar fica bloqueado com o motivo).
 */
export function preferredIntegrityLevel(
  captureType: CaptureType,
  serverModes: ServerCaptureMode[] | null,
  browser: BrowserCapabilities
): IntegrityLevel {
  if (decideCaptureOption(captureType, 'HIGH', serverModes, browser).available) return 'HIGH';
  if (decideCaptureOption(captureType, 'LOW', serverModes, browser).available) return 'LOW';
  return 'HIGH';
}

/** Rótulo do botão de iniciar, por combinação. */
export function startButtonLabel(captureType: CaptureType, level: IntegrityLevel, loading: boolean): string {
  if (captureType === 'SCREENSHOT' && level === 'HIGH') return loading ? 'EXECUTANDO CAPTURA...' : 'REGISTRAR AGORA →';
  if (loading) return 'CRIANDO REGISTRO...';
  if (captureType === 'SCREENSHOT') return 'CRIAR REGISTRO E CAPTURAR A TELA →';
  return level === 'HIGH' ? 'CRIAR REGISTRO E ABRIR O NAVEGADOR REMOTO →' : 'CRIAR REGISTRO E GRAVAR →';
}

/**
 * Passos da cadeia de custódia mostrados ao lado do formulário, para as combinações em que a coleta
 * depende do usuário (a captura de tela em alta mantém o painel de progresso de antes).
 */
export function userCaptureCustody(captureType: CaptureType, level: IntegrityLevel): { steps: string[]; note: string } | null {
  if (captureType === 'SCREENSHOT' && level === 'HIGH') return null;
  if (captureType === 'VIDEO' && level === 'HIGH') {
    return {
      steps: [
        'Registro criado no serviço de registros',
        'Navegador do Veridit aberto no servidor, no endereço do registro',
        'Gravação pelo servidor enquanto você navega (até 2 min, sem áudio)',
        'Hash SHA-256 e manifesto calculados no servidor ao parar (1 crédito)',
      ],
      note:
        'Alta integridade: o vídeo, o IP de destino, os cabeçalhos da primeira resposta e os horários são do servidor. ' +
        'O que você digita vai só para o site aberto e não é guardado; a sessão é apagada ao terminar.',
    };
  }
  if (captureType === 'VIDEO') {
    return {
      steps: [
        'Registro criado no serviço de registros',
        'Gravação da aba ou janela no seu navegador (até 2 min, sem áudio)',
        'Envio do vídeo WebM ao Veridit (1 crédito, cobrado só no envio)',
        'Cálculo do Hash SHA-256 e manifesto no recebimento do envio',
      ],
      note:
        'Baixa integridade: a data, a duração e o endereço são declarados por você. O servidor não abre a página; ' +
        'ele garante a integridade do arquivo recebido (SHA-256) e registra o IP e o momento do envio.',
    };
  }
  return {
    steps: [
      'Registro criado no serviço de registros',
      'Quadro da aba ou janela capturado no seu navegador (PNG)',
      'Envio da imagem ao Veridit (1 crédito, cobrado só no envio)',
      'Cálculo do Hash SHA-256 e manifesto no recebimento do envio',
    ],
    note:
      'Baixa integridade: a data, o endereço e o conteúdo são declarados por você. O servidor não abre a página; ' +
      'ele garante a integridade da imagem recebida (SHA-256) e registra o IP e o momento do envio.',
  };
}
