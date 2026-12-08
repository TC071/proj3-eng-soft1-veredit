import { Response } from 'express';
import { DatabaseError } from 'pg';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { formatValidationError } from '../../../shared/infra/validateBody';
import { CreateRecordUseCase } from '../usecases/CreateRecordUseCase';
import { CaptureEvidenceUseCase } from '../usecases/CaptureEvidenceUseCase';
import { GetRecordDetailsUseCase } from '../usecases/GetRecordDetailsUseCase';
import { ShareRecordUseCase } from '../usecases/ShareRecordUseCase';
import { ListRecordSharesUseCase } from '../usecases/ListRecordSharesUseCase';
import { RevokeRecordShareUseCase } from '../usecases/RevokeRecordShareUseCase';
import { IRecordRepository } from '../domain/IRecordRepository';
import { IStorageProvider } from '../domain/IStorageProvider';
import { RecordNotFoundError } from '../domain/RecordNotFoundError';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';
import { CaptureFailedError } from '../domain/CaptureFailedError';
import { manifestDownloadName, readManifestInfo } from '../domain/EvidenceManifest';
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
import { listRecordsQuerySchema } from './recordsSchemas';

/** Usuário e organização ativa da sessão. As rotas já conferiram o papel (E-04, `authorize`). */
function actorOf(req: AuthenticatedRequest): RecordActor {
  return { userId: req.user!.userId, organizationId: req.user!.organizationId };
}

export class RecordsController {
  constructor(
    private readonly createRecordUseCase: CreateRecordUseCase,
    private readonly captureEvidenceUseCase: CaptureEvidenceUseCase,
    private readonly getRecordDetailsUseCase: GetRecordDetailsUseCase,
    private readonly recordRepository: IRecordRepository,
    private readonly storageProvider: IStorageProvider,
    private readonly updateRecordAnnotationsUseCase: UpdateRecordAnnotationsUseCase,
    private readonly shareRecordUseCase?: ShareRecordUseCase,
    private readonly listRecordSharesUseCase?: ListRecordSharesUseCase,
    private readonly revokeRecordShareUseCase?: RevokeRecordShareUseCase
  ) {}

  public create = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { targetUrl, title, captureType, internalReference } = req.body;

      const record = await this.createRecordUseCase.execute({
        ...actorOf(req),
        targetUrl,
        title,
        captureType,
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
        : err instanceof TargetUrlNotAllowedError ? 400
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
      // E-05 + E-08 (D80, D83): os registros que o usuário vê na organização ativa, com filtro opcional
      const accessible = await this.recordRepository.listAccessible(actorOf(req));
      const scope = parsed.data.scope ?? 'all';
      const filtered =
        scope === 'mine'
          ? accessible.filter(({ access }) => access === 'OWNER')
          : scope === 'shared'
            ? accessible.filter(({ access }) => access === 'SHARED')
            : accessible;
      res.status(200).json({ records: filtered.map(({ record, access }) => ({ ...record, access })) });
    } catch (err: any) {
      console.error('Erro ao listar registros:', err);
      res.status(500).json({ error: 'Erro ao carregar os registros.' });
    }
  };

  /** E-08 (N2, ADR 11): lista compartilhamentos ativos de um registro. */
  public listShares = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const shares = await this.listRecordSharesUseCase!.execute(recordId, actorOf(req));
      res.status(200).json({ shares });
    } catch (err: any) {
      this.handleShareError(res, 'listar os compartilhamentos', err);
    }
  };

  /** E-08 (N2, ADR 11): compartilha um registro com um membro ou com toda a organização. */
  public shareRecord = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      const share = await this.shareRecordUseCase!.execute({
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
      await this.revokeRecordShareUseCase!.execute(recordId, shareId, actorOf(req));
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
      // ADR 3 (Segurança) + ADR 5 + E-05 (D80): só um registro que o usuário vê na organização ativa
      const record = (await this.recordRepository.findAccessible(recordId, actorOf(req)))?.record;
      if (!record || !record.filePath) {
        res.status(404).json({ error: 'Arquivo de evidência não encontrado.' });
        return;
      }

      const fileBuffer = await this.storageProvider.read(record.filePath);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="evidence_${record.id}.png"`);
      res.send(fileBuffer);
    } catch (err: any) {
      res.status(500).json({ error: 'Erro ao carregar arquivo de evidência.' });
    }
  };

  /** C-09: baixa o manifesto da coleta (JSON), exatamente os bytes cujo hash está no registro. */
  public getManifestFile = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { recordId } = req.params;
      // ADR 3 (Segurança) + ADR 5 + E-05 (D80): só um registro que o usuário vê na organização ativa
      const record = (await this.recordRepository.findAccessible(recordId, actorOf(req)))?.record;
      const manifest = record ? readManifestInfo(record) : undefined;
      if (!record || !manifest) {
        res.status(404).json({ error: 'Manifesto da evidência não encontrado.' });
        return;
      }

      const fileBuffer = await this.storageProvider.read(manifest.filePath);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${manifestDownloadName(record.id)}"`);
      res.send(fileBuffer);
    } catch (err: any) {
      res.status(500).json({ error: 'Erro ao carregar o manifesto da evidência.' });
    }
  };
}
