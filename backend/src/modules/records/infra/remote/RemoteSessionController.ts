import { Response } from 'express';
import { AuthenticatedRequest } from '../../../../shared/infra/authMiddleware';
import { RecordActor } from '../../domain/RecordActor';
import { CloseRemoteSessionUseCase } from '../../usecases/remote/CloseRemoteSessionUseCase';
import { CompleteRemoteRecordingUseCase } from '../../usecases/remote/CompleteRemoteRecordingUseCase';
import { OpenRemoteSessionUseCase } from '../../usecases/remote/OpenRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from '../../usecases/remote/StartRemoteRecordingUseCase';

/** Erro de domínio → código HTTP (pelo nome, para não importar cada classe só para o instanceof). */
const STATUS_BY_ERROR: Record<string, number> = {
  RemoteSessionLimitError: 429,
  RemoteSessionAlreadyOpenError: 409,
  RemoteSessionNotFoundError: 404,
  RemoteRecordingStateError: 409,
  TargetUrlNotAllowedError: 400,
  RecordNotFoundError: 404,
  NotRecordOwnerError: 403,
  WrongIntegrityLevelError: 400,
  WrongCaptureTypeForRemoteRecordingError: 400,
  InsufficientCaptureCreditsError: 402,
  RecordBusyError: 409,
  RecordAlreadyCompletedError: 409,
  RecordCreditConflictError: 409,
  CaptureFailedError: 422,
};

/**
 * D117 (dívida do spike): a resposta do Parar não leva caminho de arquivo do servidor, nem o da
 * evidência nem o do manifesto. O download continua pelas rotas protegidas (/file, /manifest).
 */
export function withoutServerPaths(record: any): any {
  if (!record || typeof record !== 'object') return record;
  const { filePath: _evidencePath, ...rest } = record;
  const manifest = rest.metadata?.manifest;
  if (manifest && typeof manifest === 'object') {
    const { filePath: _manifestPath, ...publicManifest } = manifest;
    rest.metadata = { ...rest.metadata, manifest: publicManifest };
  }
  return rest;
}

function actorOf(req: AuthenticatedRequest): RecordActor {
  return { userId: req.user!.userId, organizationId: req.user!.organizationId };
}

/**
 * D117: rotas REST do navegador remoto (gravação em alta integridade).
 * - S: só traduz HTTP ↔ casos de uso; a regra fica nos casos de uso.
 */
export class RemoteSessionController {
  constructor(
    private readonly openSession: OpenRemoteSessionUseCase,
    private readonly closeSession: CloseRemoteSessionUseCase,
    private readonly startRecording: StartRemoteRecordingUseCase,
    private readonly completeRecording: CompleteRemoteRecordingUseCase,
    /** Tempo máximo da gravação, para a tela mostrar a contagem. */
    private readonly maxRecordingMs: number
  ) {}

  open = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 201, async () => {
      const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId.trim() : '';
      if (!recordId) return { status: 400, body: { error: 'Informe o registro a gravar (recordId).' } };
      const session = await this.openSession.execute({ ...actorOf(req), recordId });
      return { ...session, maxRecordingMs: this.maxRecordingMs };
    });

  close = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 200, async () => {
      await this.closeSession.execute(actorOf(req));
      return { closed: true };
    });

  start = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 201, async () => ({
      ...(await this.startRecording.execute(actorOf(req))),
      maxRecordingMs: this.maxRecordingMs,
    }));

  /** Parar: conclui a evidência e devolve o registro (sem caminho de arquivo, D117). */
  stop = (req: AuthenticatedRequest, res: Response) =>
    this.run(res, 200, async () => {
      const record = await this.completeRecording.execute(actorOf(req));
      return { message: 'Gravação concluída e integridade registrada com sucesso.', record: withoutServerPaths(record) };
    });

  private async run(res: Response, okStatus: number, work: () => Promise<any>): Promise<void> {
    try {
      const result = await work();
      if (result && typeof result.status === 'number' && result.body) {
        res.status(result.status).json(result.body);
        return;
      }
      res.status(okStatus).json(result);
    } catch (err: any) {
      const status = STATUS_BY_ERROR[err?.name];
      if (status) {
        res.status(status).json({
          error: err.message,
          ...(status === 403 ? { code: 'FORBIDDEN_OPERATION' } : {}),
          ...(status === 402 ? { code: 'INSUFFICIENT_CREDITS' } : {}),
        });
        return;
      }
      // C-03: o detalhe vai para o log
      console.error('[remote] erro na sessão remota:', err?.message ?? err);
      res.status(500).json({ error: 'Erro interno no navegador remoto.' });
    }
  }
}
