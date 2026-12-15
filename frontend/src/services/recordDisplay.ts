/**
 * Regras de exibição de registros que não dependem da tela (livro de registros e detalhes).
 * Ficam fora do DashboardPage para serem testadas sem DOM (D104).
 */

/** O mínimo do registro que estas regras leem. */
export interface DisplayRecord {
  status: string;
  captureType: string;
  /** D116. Ausente em backends anteriores: deduzido por integrityLevelOf. */
  integrityLevel?: string;
  sha256Hash?: string;
  capturedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  metadata?: { capture?: { source?: string; durationMs?: number } };
}

/**
 * D98/D100: período exibido do registro. No vídeo enviado pelo cliente (CLIENT_UPLOAD), início e fim
 * são os da gravação declarada (`capturedAt` e `capturedAt + durationMs`), e não o processamento do
 * envio no servidor (`startedAt`/`finishedAt`, que duram milissegundos).
 */
export function collectionPeriod(rec: DisplayRecord): { start?: string; end?: string; clientUpload: boolean } {
  const capture = rec.metadata?.capture;
  if (capture?.source === 'CLIENT_UPLOAD') {
    // D118: o quadro de tela é um instante (início = fim = horário declarado do quadro)
    const end =
      rec.capturedAt && typeof capture.durationMs === 'number'
        ? new Date(new Date(rec.capturedAt).getTime() + capture.durationMs).toISOString()
        : rec.captureType === 'SCREENSHOT'
          ? rec.capturedAt
          : undefined;
    return { start: rec.capturedAt, end, clientUpload: true };
  }
  return { start: rec.startedAt, end: rec.finishedAt, clientUpload: false };
}

/** D105: registro de vídeo criado, mas ainda sem gravação enviada ("Aguardando gravação"). */
export function isAwaitingRecording(rec: DisplayRecord): boolean {
  return rec.captureType === 'VIDEO' && rec.status === 'PENDING' && !rec.sha256Hash;
}

/**
 * D116: nível de integridade do registro. Sem o campo (backend anterior à D116), deduz como a
 * migração: vídeo enviado pelo navegador é baixa; o resto, alta.
 */
export function integrityLevelOf(rec: DisplayRecord): 'HIGH' | 'LOW' {
  if (rec.integrityLevel === 'HIGH' || rec.integrityLevel === 'LOW') return rec.integrityLevel;
  return rec.metadata?.capture?.source === 'CLIENT_UPLOAD' ? 'LOW' : 'HIGH';
}

/**
 * D116-D118: registro criado que ainda espera a coleta feita pela tela do usuário (vídeo nas duas
 * integridades, quadro de tela na baixa). O de tela em alta é capturado pelo servidor na hora.
 */
export function isAwaitingUserCapture(rec: DisplayRecord): boolean {
  if (rec.status !== 'PENDING' || rec.sha256Hash) return false;
  return rec.captureType === 'VIDEO' || (rec.captureType === 'SCREENSHOT' && integrityLevelOf(rec) === 'LOW');
}

/** Como a evidência foi coletada, para a linha abaixo dela nos detalhes. */
export function collectionDescription(rec: DisplayRecord): string {
  const source = rec.metadata?.capture?.source;
  if (rec.captureType === 'VIDEO') {
    if (source === 'CLIENT_UPLOAD') return 'Gravação da tela do usuário, feita no navegador dele · Formato WebM';
    if (source === 'REMOTE_BROWSER') return 'Gravação no navegador remoto do Veridit, feita pelo servidor · Formato WebM';
    return 'Gravação de navegação · Formato WebM';
  }
  if (source === 'CLIENT_UPLOAD') return 'Quadro da tela do usuário, capturado no navegador dele · Formato PNG';
  return 'Página inteira, capturada pelo servidor · Formato PNG';
}
