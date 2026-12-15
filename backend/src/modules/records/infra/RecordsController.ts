import { Response } from 'express';
import { DatabaseError } from 'pg';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { formatValidationError } from '../../../shared/infra/validateBody';
import { CreateRecordUseCase } from '../usecases/CreateRecordUseCase';
import { CaptureEvidenceUseCase } from '../usecases/CaptureEvidenceUseCase';
import { GetRecordDetailsUseCase } from '../usecases/GetRecordDetailsUseCase';
import { ListRecordsUseCase } from '../usecases/ListRecordsUseCase';
import { GetEvidenceFileUseCase } from '../usecases/GetEvidenceFileUseCase';
import { GetManifestFileUseCase } from '../usecases/GetManifestFileUseCase';
import { GenerateRecordReportUseCase } from '../../reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from '../../reports/usecases/GenerateRecordZipUseCase';
import { ReportIntegrityError, ReportUnavailableError } from '../../reports/domain/ReportData';
import { ShareRecordUseCase } from '../usecases/ShareRecordUseCase';
import { ListRecordSharesUseCase } from '../usecases/ListRecordSharesUseCase';
import { RevokeRecordShareUseCase } from '../usecases/RevokeRecordShareUseCase';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { UpdateRecordAnnotationsUseCase } from '../usecases/UpdateRecordAnnotationsUseCase';
import { RecordValidationError } from '../domain/RecordValidationError';
import { RecordAlreadyCompletedError, RecordBusyError } from '../domain/RecordBusyError';
import { RecordActor } from '../domain/RecordActor';
import { NotRecordOwnerError } from '../domain/NotRecordOwnerError';
import { InsufficientCaptureCreditsError, RecordCreditConflictError } from '../domain/ICreditWallet';
import {
  EvidenceAlreadySharedError,
  InvalidShareTargetError,
  ShareNotFoundError,
} from '../domain/EvidenceShare';
import { UnsupportedCaptureTypeError } from '../domain/ICaptureStrategyRegistry';
import { IngestUploadedVideoUseCase } from '../usecases/IngestUploadedVideoUseCase';
import {
  EmptyVideoError,
  RecordedAtOutOfRangeError,
  UnsupportedVideoMimeTypeError,
  VideoContentNotWebmError,
  VideoDurationOutOfRangeError,
  VideoTooLargeError,
  WrongCaptureTypeForUploadError,
} from '../domain/VideoUploadErrors';
import { ScreenshotUploadRequest, VideoUploadRequest } from './videoUploadMiddleware';
import { WrongIntegrityLevelError } from '../domain/IntegrityLevel';
import { ListCaptureModesUseCase } from '../usecases/ListCaptureModesUseCase';
import { listRecordsQuerySchema, uploadScreenshotMetadataSchema, uploadVideoMetadataSchema } from './recordsSchemas';
import { IngestUploadedScreenshotUseCase } from '../usecases/IngestUploadedScreenshotUseCase';
import {
  CapturedAtOutOfRangeError,
  EmptyScreenshotError,
  ScreenshotContentNotPngError,
  ScreenshotTooLargeError,
  UnsupportedScreenshotMimeTypeError,
  WrongCaptureTypeForScreenshotUploadError,
} from '../domain/ScreenshotUploadErrors';

/** Usuário e organização ativa da sessão. As rotas já conferiram o papel (E-04, `authorize`). */
function actorOf(req: AuthenticatedRequest): RecordActor {
  return { userId: req.user!.userId, organizationId: req.user!.organizationId };
}

/**
 * C-10 (SOLID — S e D): o controller não acessa repositórios nem storage diretamente;
 * delega cada ação HTTP ao caso de uso correspondente.
 */
export class RecordsController {
  constructor(
    private readonly createRecordUseCase: CreateRecordUseCase,
    private readonly captureEvidenceUseCase: CaptureEvidenceUseCase,
    private readonly getRecordDetailsUseCase: GetRecordDetailsUseCase,
    private readonly listRecordsUseCase: ListRecordsUseCase,
    private readonly getEvidenceFileUseCase: GetEvidenceFileUseCase,
    private readonly getManifestFileUseCase: GetManifestFileUseCase,
    private readonly updateRecordAnnotationsUseCase: UpdateRecordAnnotationsUseCase,
    private readonly shareRecordUseCase: ShareRecordUseCase,
    private readonly listRecordSharesUseCase: ListRecordSharesUseCase,
    private readonly revokeRecordShareUseCase: RevokeRecordShareUseCase,
    private readonly generateRecordReportUseCase?: GenerateRecordReportUseCase,
    private readonly generateRecordZipUseCase?: GenerateRecordZipUseCase,
    private readonly ingestUploadedVideoUseCase?: IngestUploadedVideoUseCase,
    private readonly listCaptureModesUseCase?: ListCaptureModesUseCase,
    private readonly ingestUploadedScreenshotUseCase?: IngestUploadedScreenshotUseCase
  ) {}

  public create = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { targetUrl, title, captureType, integrityLevel, internalReference } = req.body;

      const record = await this.createRecordUseCase.execute({
        ...actorOf(req),
        targetUrl,
        title,
        captureType,
        integrityLevel,
        internalReference,
      });

      res.status(201).json({
        message: 'Registro iniciado com sucesso.',
        record,
      });
    } catch (err: any) {
      // C-03: erro do Postgres nunca vai para o cliente
      if (err instanceof DatabaseError) {
        console.error('Erro ao criar registro:', err);
        res.status(500).json({ error: 'Não foi possível iniciar o registro.' });
        return;
      }
      res.status(400).json({ error: err.message });
    }
  };

  /** D116: combinações de tipo e nível que este servidor oferece na tela de nova captura. */
  public listCaptureModes = (_req: AuthenticatedRequest, res: Response): void => {
    const modes = this.listCaptureModesUseCase?.execute() ?? [];
    res.status(200).json({ modes });
  };

  public capture = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const record = await this.captureEvidenceUseCase.execute({ recordId, ...actorOf(req) });

      res.status(200).json({
        message: 'Captura realizada e integridade registrada com sucesso.',
        record,
      });
    } catch (err: any) {
      const status =
        err instanceof RecordNotFoundError ? 404
        : err instanceof TargetUrlNotAllowedError
          || err instanceof UnsupportedCaptureTypeError
          || err instanceof WrongIntegrityLevelError ? 400
        : err instanceof InsufficientCaptureCreditsError ? 402
        : err instanceof CaptureFailedError ? 422
        : err instanceof RecordAlreadyCompletedError || err instanceof RecordBusyError || err instanceof RecordCreditConflictError ? 409
        : err instanceof NotRecordOwnerError ? 403
        : 500;
      // Erro inesperado (do banco, por exemplo): a mensagem interna não vai para o usuário
      res.status(status).json({
        error: status === 500 ? 'Erro ao capturar o registro.' : err.message,
        ...(status === 403 ? { code: 'FORBIDDEN_OPERATION' } : {}),
        ...(status === 402 ? { code: 'INSUFFICIENT_CREDITS' } : {}),
      });
    }
  };

  /**
   * D98 (REQ 09, modo cliente): recebe o WebM gravado no navegador (multipart, campo `file`) e
   * delega ao IngestUploadedVideoUseCase. O multipart já foi lido por `receiveVideoUpload`.
   */
  public uploadVideo = async (req: VideoUploadRequest, res: Response): Promise<void> => {
    if (!this.ingestUploadedVideoUseCase) {
      res.status(501).json({ error: 'Envio de vídeo indisponível.' });
      return;
    }
    const file = req.uploadedVideo;
    if (!file) {
      res.status(400).json({ error: 'Envie o vídeo no campo "file".' });
      return;
    }
    const metadata = uploadVideoMetadataSchema.safeParse(req.body ?? {});
    if (!metadata.success) {
      res.status(400).json(formatValidationError(metadata.error));
      return;
    }
    try {
      const { recordId } = req.params;
      const record = await this.ingestUploadedVideoUseCase.execute({
        recordId,
        ...actorOf(req),
        buffer: file.buffer,
        mimeType: file.mimeType,
        sizeBytes: file.buffer.length,
        declaredDurationMs: metadata.data.declaredDurationMs,
        recordedAtUtc: metadata.data.recordedAtUtc,
        clientUserAgent: String(req.headers['user-agent'] ?? ''),
        clientIp: req.ip ?? '',
      });

      res.status(200).json({ message: 'Vídeo recebido e integridade registrada com sucesso.', record });
    } catch (err: any) {
      const status =
        err instanceof RecordNotFoundError ? 404
        : err instanceof WrongCaptureTypeForUploadError
          || err instanceof WrongIntegrityLevelError
          || err instanceof VideoDurationOutOfRangeError
          || err instanceof EmptyVideoError
          || err instanceof RecordedAtOutOfRangeError ? 400
        : err instanceof UnsupportedVideoMimeTypeError || err instanceof VideoContentNotWebmError ? 415
        : err instanceof VideoTooLargeError ? 413
        : err instanceof InsufficientCaptureCreditsError ? 402
        : err instanceof CaptureFailedError ? 422
        : err instanceof RecordAlreadyCompletedError || err instanceof RecordBusyError || err instanceof RecordCreditConflictError ? 409
        : err instanceof NotRecordOwnerError ? 403
        : 500;
      if (status === 500) console.error('Erro ao receber o vídeo:', err);
      res.status(status).json({
        error: status === 500 ? 'Erro ao receber o vídeo.' : err.message,
        ...(status === 403 ? { code: 'FORBIDDEN_OPERATION' } : {}),
        ...(status === 402 ? { code: 'INSUFFICIENT_CREDITS' } : {}),
      });
    }
  };

  /**
   * D118: recebe o PNG de um quadro da tela do usuário (multipart, campo `file`) e delega ao
   * IngestUploadedScreenshotUseCase. O multipart já foi lido por `receiveScreenshotUpload`.
   */
  public uploadScreenshot = async (req: ScreenshotUploadRequest, res: Response): Promise<void> => {
    if (!this.ingestUploadedScreenshotUseCase) {
      res.status(501).json({ error: 'Envio de captura de tela indisponível.' });
      return;
    }
    const file = req.uploadedScreenshot;
    if (!file) {
      res.status(400).json({ error: 'Envie a imagem no campo "file".' });
      return;
    }
    const metadata = uploadScreenshotMetadataSchema.safeParse(req.body ?? {});
    if (!metadata.success) {
      res.status(400).json(formatValidationError(metadata.error));
      return;
    }
    try {
      const record = await this.ingestUploadedScreenshotUseCase.execute({
        recordId: req.params.recordId,
        ...actorOf(req),
        buffer: file.buffer,
        mimeType: file.mimeType,
        capturedAtUtc: metadata.data.capturedAtUtc,
        clientUserAgent: String(req.headers['user-agent'] ?? ''),
        clientIp: req.ip ?? '',
      });
      res.status(200).json({ message: 'Captura de tela recebida e integridade registrada com sucesso.', record });
    } catch (err: any) {
      const status =
        err instanceof RecordNotFoundError ? 404
        : err instanceof WrongCaptureTypeForScreenshotUploadError
          || err instanceof WrongIntegrityLevelError
          || err instanceof EmptyScreenshotError
          || err instanceof CapturedAtOutOfRangeError ? 400
        : err instanceof UnsupportedScreenshotMimeTypeError || err instanceof ScreenshotContentNotPngError ? 415
        : err instanceof ScreenshotTooLargeError ? 413
        : err instanceof InsufficientCaptureCreditsError ? 402
        : err instanceof CaptureFailedError ? 422
        : err instanceof RecordAlreadyCompletedError || err instanceof RecordBusyError || err instanceof RecordCreditConflictError ? 409
        : err instanceof NotRecordOwnerError ? 403
        : 500;
      if (status === 500) console.error('Erro ao receber a captura de tela:', err);
      res.status(status).json({
        error: status === 500 ? 'Erro ao receber a captura de tela.' : err.message,
        ...(status === 403 ? { code: 'FORBIDDEN_OPERATION' } : {}),
        ...(status === 402 ? { code: 'INSUFFICIENT_CREDITS' } : {}),
      });
    }
  };

  // C-13: editar título e referência interna (anotações fora do hash)
  public updateAnnotations = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const { title, internalReference } = req.body ?? {};
      const record = await this.updateRecordAnnotationsUseCase.execute({
        recordId,
        ...actorOf(req),
        title,
        internalReference,
      });

      res.status(200).json({ message: 'Registro atualizado com sucesso.', record });
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else if (err instanceof RecordValidationError) {
        res.status(400).json({ error: err.message });
      } else if (err instanceof RecordBusyError) {
        res.status(409).json({ error: err.message });
      } else if (err instanceof NotRecordOwnerError) {
        res.status(403).json({ error: err.message, code: 'FORBIDDEN_OPERATION' });
      } else {
        res.status(500).json({ error: 'Erro ao atualizar o registro.' });
      }
    }
  };

  public getDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const result = await this.getRecordDetailsUseCase.execute(recordId, actorOf(req));

      res.status(200).json(result);
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else {
        console.error('Erro ao carregar registro:', err);
        res.status(500).json({ error: 'Erro ao carregar o registro.' });
      }
    }
  };

  public listByUser = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const parsed = listRecordsQuerySchema.safeParse(req.query ?? {});
      if (!parsed.success) {
        res.status(400).json(formatValidationError(parsed.error));
        return;
      }
      // C-10 + E-05 + E-08: delega a listagem e o filtro de escopo ao ListRecordsUseCase
      const accessible = await this.listRecordsUseCase.execute(actorOf(req), parsed.data.scope ?? 'all');
      res.status(200).json({ records: accessible.map(({ record, access }) => ({ ...record, access })) });
    } catch (err: any) {
      console.error('Erro ao listar registros:', err);
      res.status(500).json({ error: 'Erro ao carregar os registros.' });
    }
  };

  /** E-08 (N2, ADR 11): lista compartilhamentos ativos de um registro. */
  public listShares = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const shares = await this.listRecordSharesUseCase.execute(recordId, actorOf(req));
      res.status(200).json({ shares });
    } catch (err: any) {
      this.handleShareError(res, 'listar os compartilhamentos', err);
    }
  };

  /** E-08 (N2, ADR 11): compartilha um registro com um membro ou com toda a organização. */
  public shareRecord = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const share = await this.shareRecordUseCase.execute({
        recordId,
        ...actorOf(req),
        sharedWithUserId: req.body.sharedWithUserId,
      });
      res.status(201).json({ message: 'Evidência compartilhada com sucesso.', share });
    } catch (err: any) {
      this.handleShareError(res, 'compartilhar o registro', err);
    }
  };

  /** E-08 (N2, ADR 11): revoga um compartilhamento ativo de um registro. */
  public revokeShare = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId, shareId } = req.params;
      await this.revokeRecordShareUseCase.execute(recordId, shareId, actorOf(req));
      res.status(204).send();
    } catch (err: any) {
      this.handleShareError(res, 'revogar o compartilhamento', err);
    }
  };

  private handleShareError(res: Response, action: string, err: any): void {
    if (err instanceof RecordNotFoundError || err instanceof ShareNotFoundError) {
      res.status(404).json({ error: err.message });
    } else if (err instanceof NotRecordOwnerError) {
      res.status(403).json({ error: err.message, code: 'FORBIDDEN_OPERATION' });
    } else if (err instanceof InvalidShareTargetError) {
      res.status(400).json({ error: err.message });
    } else if (err instanceof EvidenceAlreadySharedError) {
      res.status(409).json({ error: err.message });
    } else {
      console.error(`Erro ao ${action}:`, err);
      res.status(500).json({ error: `Não foi possível ${action}.` });
    }
  }

  public getEvidenceFile = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const file = await this.getEvidenceFileUseCase.execute(recordId, actorOf(req));
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
      res.send(file.buffer);
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else {
        res.status(500).json({ error: 'Erro ao carregar arquivo de evidência.' });
      }
    }
  };

  /** C-09 + C-10: baixa o manifesto da coleta (JSON), exatamente os bytes cujo hash está no registro. */
  public getManifestFile = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const manifest = await this.getManifestFileUseCase.execute(recordId, actorOf(req));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${manifest.fileName}"`);
      res.send(manifest.buffer);
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else {
        res.status(500).json({ error: 'Erro ao carregar o manifesto da evidência.' });
      }
    }
  };

  /** REQ 14 (C15): gera e baixa o relatório PDF do registro com os campos do Apêndice A e hashes. */
  public getReport = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (!this.generateRecordReportUseCase) {
      res.status(501).json({ error: 'Geração de relatório PDF indisponível.' });
      return;
    }
    try {
      const { recordId } = req.params;
      const report = await this.generateRecordReportUseCase.execute(recordId, actorOf(req));
      res.setHeader('Content-Type', report.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${report.fileName}"`);
      res.send(report.buffer);
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else if (err instanceof ReportUnavailableError || err instanceof ReportIntegrityError) {
        res.status(409).json({ error: err.message });
      } else {
        console.error('Erro ao gerar relatório PDF:', err);
        res.status(500).json({ error: 'Erro ao gerar o relatório do registro.' });
      }
    }
  };

  /** REQ 15 (C16): empacota e baixa o arquivo ZIP com evidência, manifesto e relatório PDF. */
  public getZip = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (!this.generateRecordZipUseCase) {
      res.status(501).json({ error: 'Geração de pacote ZIP indisponível.' });
      return;
    }
    try {
      const { recordId } = req.params;
      const zip = await this.generateRecordZipUseCase.execute(recordId, actorOf(req));
      res.setHeader('Content-Type', zip.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${zip.fileName}"`);
      res.send(zip.buffer);
    } catch (err: any) {
      if (err instanceof RecordNotFoundError) {
        res.status(404).json({ error: err.message });
      } else if (err instanceof ReportUnavailableError || err instanceof ReportIntegrityError) {
        res.status(409).json({ error: err.message });
      } else {
        console.error('Erro ao gerar arquivo ZIP:', err);
        res.status(500).json({ error: 'Erro ao gerar o arquivo ZIP do registro.' });
      }
    }
  };
}
