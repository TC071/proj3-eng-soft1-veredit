/**
 * Regras de exibição de registros que não dependem da tela (livro de registros e detalhes).
 * Ficam fora do DashboardPage para serem testadas sem DOM (D104).
 */

/** O mínimo do registro que estas regras leem. */
export interface DisplayRecord {
  status: string;
  captureType: string;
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
    const end =
      rec.capturedAt && typeof capture.durationMs === 'number'
        ? new Date(new Date(rec.capturedAt).getTime() + capture.durationMs).toISOString()
        : undefined;
    return { start: rec.capturedAt, end, clientUpload: true };
  }
  return { start: rec.startedAt, end: rec.finishedAt, clientUpload: false };
}

/** D105: registro de vídeo criado, mas ainda sem gravação enviada ("Aguardando gravação"). */
export function isAwaitingRecording(rec: DisplayRecord): boolean {
  return rec.captureType === 'VIDEO' && rec.status === 'PENDING' && !rec.sha256Hash;
}
