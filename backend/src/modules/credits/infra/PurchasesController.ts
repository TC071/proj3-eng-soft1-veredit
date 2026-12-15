import { Response } from 'express';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { can } from '../../identity/domain/Permissions';
import { ListCreditPackagesUseCase } from '../usecases/ListCreditPackagesUseCase';
import { CreatePurchaseUseCase } from '../usecases/CreatePurchaseUseCase';
import { GetPurchaseUseCase } from '../usecases/GetPurchaseUseCase';
import { ConfirmPurchaseUseCase } from '../usecases/ConfirmPurchaseUseCase';
import { CancelPurchaseUseCase } from '../usecases/CancelPurchaseUseCase';
import { ListPurchasesUseCase } from '../usecases/ListPurchasesUseCase';
import { PurchaseActor } from '../usecases/purchaseView';
import {
  BalanceCeilingError,
  BillingValidationError,
  PackageNotFoundError,
  PurchaseExpiredError,
  PurchaseNotFoundError,
  PurchaseNotPendingError,
} from '../domain/PurchaseErrors';
import { purchaseIdSchema } from './creditsSchemas';

/**
 * R4 (REQ 05 e 06, SOLID — S): /api/credits/packages e /api/credits/purchases.
 * Só traduz HTTP: organização ativa e papel vêm do token (D90), e os erros de domínio viram status.
 */
export class PurchasesController {
  constructor(
    private readonly listPackagesUseCase: ListCreditPackagesUseCase,
    private readonly createPurchaseUseCase: CreatePurchaseUseCase,
    private readonly getPurchaseUseCase: GetPurchaseUseCase,
    private readonly confirmPurchaseUseCase: ConfirmPurchaseUseCase,
    private readonly cancelPurchaseUseCase: CancelPurchaseUseCase,
    private readonly listPurchasesUseCase: ListPurchasesUseCase
  ) {}

  public packages = async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'listar os pacotes', async () => {
      res.status(200).json({ packages: await this.listPackagesUseCase.execute() });
    });
  };

  public create = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'criar a compra', async () => {
      const purchase = await this.createPurchaseUseCase.execute({
        organizationId: req.user!.organizationId,
        buyerId: req.user!.userId,
        packageId: req.body.packageId,
        billing: req.body.billing,
      });
      res.status(201).json({ purchase });
    });
  };

  public list = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'listar as compras', async () => {
      res.status(200).json({ purchases: await this.listPurchasesUseCase.execute(req.user!.organizationId) });
    });
  };

  public show = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.withPurchaseId(req, res, 'consultar a compra', async (id) => {
      res.status(200).json({ purchase: await this.getPurchaseUseCase.execute(actorOf(req), id) });
    });
  };

  public confirm = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.withPurchaseId(req, res, 'confirmar a compra', async (id) => {
      const result = await this.confirmPurchaseUseCase.execute(actorOf(req), id);
      res.status(200).json({ message: 'Compra confirmada. Os créditos já estão na carteira.', ...result });
    });
  };

  public cancel = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.withPurchaseId(req, res, 'cancelar a compra', async (id) => {
      const purchase = await this.cancelPurchaseUseCase.execute(actorOf(req), id);
      res.status(200).json({ message: 'Compra cancelada.', purchase });
    });
  };

  /** Id malformado é o mesmo que inexistente (404), sem consultar o banco. */
  private async withPurchaseId(
    req: AuthenticatedRequest,
    res: Response,
    action: string,
    work: (id: string) => Promise<void>
  ): Promise<void> {
    const id = purchaseIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(404).json({ error: new PurchaseNotFoundError().message });
      return;
    }
    await this.handle(res, action, () => work(id.data));
  }

  /** Erros de domínio viram 400/404/409; o resto, 500 genérico, sem a mensagem interna (C-03). */
  private async handle(res: Response, action: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err: any) {
      if (err instanceof BillingValidationError) {
        res.status(400).json({ error: err.message, fields: { [`billing.${err.field}`]: err.message } });
        return;
      }
      if (err instanceof PackageNotFoundError || err instanceof PurchaseNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      if (err instanceof PurchaseExpiredError) {
        res.status(409).json({ error: err.message, code: 'PURCHASE_EXPIRED' });
        return;
      }
      if (err instanceof PurchaseNotPendingError) {
        res.status(409).json({ error: err.message, code: 'PURCHASE_NOT_PENDING', status: err.status });
        return;
      }
      if (err instanceof BalanceCeilingError) {
        res.status(409).json({ error: err.message, code: 'BALANCE_CEILING' });
        return;
      }
      // Sem o corpo do pedido no log: ele tem CPF, telefone e endereço
      console.error(`Erro ao ${action}:`, err?.message ?? err);
      res.status(500).json({ error: `Não foi possível ${action}.` });
    }
  }
}

/** O comprador ou um administrador (credits:purchase) resolve a compra (P2). */
function actorOf(req: AuthenticatedRequest): PurchaseActor {
  return {
    userId: req.user!.userId,
    organizationId: req.user!.organizationId,
    isOrganizationAdmin: can(req.user!.organizationRole, 'credits:purchase'),
  };
}
