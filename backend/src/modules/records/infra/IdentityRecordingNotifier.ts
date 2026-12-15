import { IEmailQueue } from '../../identity/domain/IEmailQueue';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import {
  IRecordingNotifier,
  RecordingCompletedNotification,
} from '../domain/IRecordingNotifier';

/**
 * REQ 10 (C05, ADR 8, SOLID — D):
 * Adaptador que resolve o e-mail do usuário no módulo de identidade e enfileira
 * a confirmação de gravação de vídeo no C05 (sem anexos, apenas link do Portal Web).
 */
export class IdentityRecordingNotifier implements IRecordingNotifier {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly emailQueue: IEmailQueue,
    private readonly frontendBaseUrl: string
  ) {}

  public async notifyRecordingCompleted(data: RecordingCompletedNotification): Promise<void> {
    const user = await this.userRepository.findById(data.userId);
    if (!user) return;

    const baseUrl = this.frontendBaseUrl.replace(/\/+$/, '');
    await this.emailQueue.enqueue({
      to: user.email,
      template: 'recordingConfirmed',
      data: {
        name: user.name,
        recordId: data.recordId,
        recordTitle: data.recordTitle,
        targetUrl: data.targetUrl,
        sha256Hash: data.sha256Hash,
        capturedAt: data.capturedAt.toISOString(),
        origin: data.origin,
        integrityLevel: data.integrityLevel,
        recordUrl: `${baseUrl}/registros/${data.recordId}`,
      },
    });
  }
}
