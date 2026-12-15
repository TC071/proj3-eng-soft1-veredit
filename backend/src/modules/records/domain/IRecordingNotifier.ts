import type { ManifestSource } from './EvidenceManifest';
import { IntegrityLevel } from './IntegrityLevel';

export interface RecordingCompletedNotification {
  userId: string;
  recordId: string;
  recordTitle: string;
  targetUrl: string;
  sha256Hash: string;
  capturedAt: Date;
  /**
   * EM-03 (D122): quem gravou (o `source` do manifesto): REMOTE_BROWSER (navegador remoto, D117),
   * CLIENT_UPLOAD (navegador do usuário, D98) ou SERVER_CAPTURE (fallback oculto da D98).
   */
  origin: ManifestSource;
  integrityLevel: IntegrityLevel;
}

/**
 * REQ 10 (C05, ADR 8, SOLID — D e I):
 * Porta para enfileirar e-mail de confirmação de gravação de conteúdo concluída,
 * desacoplando o módulo de registros da caixa de saída de e-mails do módulo de identidade.
 */
export interface IRecordingNotifier {
  notifyRecordingCompleted(data: RecordingCompletedNotification): Promise<void>;
}
