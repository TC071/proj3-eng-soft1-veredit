import { IEmailQueue } from '../../identity/domain/IEmailQueue';
import { IUserRepository } from '../../identity/domain/IUserRepository';
import { IScreenCaptureNotifier, ScreenCaptureCompletedNotification } from '../domain/IScreenCaptureNotifier';

/**
 * REQ 11 (C05, ADR 8, EM-01), princípio D: adaptador que resolve o e-mail do usuário no módulo de
 * identidade e enfileira a confirmação de captura de tela (sem anexos, só o link do Portal Web).
 * Mesmo padrão do IdentityRecordingNotifier. Usuário apagado: não enfileira e não falha.
 */
export class IdentityScreenCaptureNotifier implements IScreenCaptureNotifier {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly emailQueue: IEmailQueue,
    private readonly frontendBaseUrl: string
  ) {}

  public async notifyScreenCaptureCompleted(data: ScreenCaptureCompletedNotification): Promise<void> {
    const user = await this.userRepository.findById(data.userId);
    if (!user) return;

    const baseUrl = this.frontendBaseUrl.replace(/\/+$/, '');
    await this.emailQueue.enqueue({
      to: user.email,
      template: 'screenCaptureConfirmed',
      data: {
        name: user.name,
        recordId: data.recordId,
        recordTitle: data.recordTitle,
        targetUrl: data.targetUrl,
        sha256Hash: data.sha256Hash,
        capturedAt: data.capturedAt.toISOString(),
        origin: data.origin,
        integrityLevel: data.integrityLevel,
        ...(typeof data.httpStatus === 'number' ? { httpStatus: data.httpStatus } : {}),
        recordUrl: `${baseUrl}/registros/${data.recordId}`,
      },
    });
  }
}
