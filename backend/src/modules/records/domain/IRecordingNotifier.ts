export interface RecordingCompletedNotification {
  userId: string;
  recordId: string;
  recordTitle: string;
  targetUrl: string;
  sha256Hash: string;
  capturedAt: Date;
}

/**
 * REQ 10 (C05, ADR 8, SOLID — D e I):
 * Porta para enfileirar e-mail de confirmação de gravação de conteúdo concluída,
 * desacoplando o módulo de registros da caixa de saída de e-mails do módulo de identidade.
 */
export interface IRecordingNotifier {
  notifyRecordingCompleted(data: RecordingCompletedNotification): Promise<void>;
}
