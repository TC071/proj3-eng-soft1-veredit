import { Response } from 'express';
import { AuthenticatedRequest } from '../../../../shared/infra/authMiddleware';
import { CloseRemoteSessionUseCase } from '../../usecases/remote/CloseRemoteSessionUseCase';
import { OpenRemoteSessionUseCase } from '../../usecases/remote/OpenRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from '../../usecases/remote/StartRemoteRecordingUseCase';
import { StopRemoteRecordingUseCase } from '../../usecases/remote/StopRemoteRecordingUseCase';

const STATUS_BY_ERROR: Record<string, number> = {
  RemoteSessionLimitError: 429,
  RemoteSessionAlreadyOpenError: 409,
  RemoteSessionNotFoundError: 404,
  RemoteRecordingStateError: 409,
  TargetUrlNotAllowedError: 400,
};

/**
 * Spike D01: rotas REST do navegador remoto.
 * - S: só traduz HTTP ↔ casos de uso; a regra fica nos casos de uso.
 */
export class RemoteSessionController {
  constructor(
    private readonly openSession: OpenRemoteSessionUseCase,
    private readonly closeSession: CloseRemoteSessionUseCase,
    private readonly startRecording: StartRemoteRecordingUseCase,
    private readonly stopRecording: StopRemoteRecordingUseCase
  ) {}

  open = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 201, () =>
      this.openSession.execute({
        ownerId: req.user!.userId,
        initialUrl: typeof req.body?.url === 'string' && req.body.url.trim() ? req.body.url.trim() : undefined,
      })
    );

  close = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 200, async () => {
      await this.closeSession.execute({ ownerId: req.user!.userId });
      return { closed: true };
    });

  start = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 201, () => this.startRecording.execute({ ownerId: req.user!.userId }));

  stop = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 200, () => this.stopRecording.execute({ ownerId: req.user!.userId }));

  private async run(res: Response, okStatus: number, work: () => Promise<unknown>): Promise<void> {
    try {
      res.status(okStatus).json(await work());
    } catch (err: any) {
      const status = STATUS_BY_ERROR[err?.name];
      if (status) {
        res.status(status).json({ error: err.message });
        return;
      }
      console.error('[remote] erro na sessão remota:', err?.message ?? err);
      res.status(500).json({ error: 'Erro interno na sessão remota.' });
    }
  }
}
