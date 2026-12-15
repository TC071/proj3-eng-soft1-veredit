import { Response } from 'express';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { formatValidationError } from '../../../shared/infra/validateBody';
import { GetBalanceUseCase } from '../usecases/GetBalanceUseCase';
import { ListStatementUseCase } from '../usecases/ListStatementUseCase';
import { GrantCreditsUseCase } from '../usecases/GrantCreditsUseCase';
import { CreditValidationError } from '../domain/CreditErrors';
import { statementQuerySchema } from './creditsSchemas';

/**
 * E-06: /api/credits. Sempre a carteira da organização ATIVA (D90): a organização não vem na URL,
 * então não há como pedir a carteira de outra. O papel já foi conferido pelo `authorize`.
 */
export class CreditsController {
  constructor(
    private readonly getBalanceUseCase: GetBalanceUseCase,
    private readonly listStatementUseCase: ListStatementUseCase,
    private readonly grantCreditsUseCase: GrantCreditsUseCase,
    /** P3: a tela esconde o formulário de concessão quando desligada (quem garante é a rota). */
    private readonly options: { manualGrantEnabled: boolean } = { manualGrantEnabled: true }
  ) {}

  public balance = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'consultar o saldo', async () => {
      const balance = await this.getBalanceUseCase.execute(req.user!.organizationId);
      res.status(200).json({ ...balance, manualGrantEnabled: this.options.manualGrantEnabled });
    });
  };

  public statement = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const query = statementQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json(formatValidationError(query.error));
      return;
    }
    await this.handle(res, 'consultar o extrato', async () => {
      res.status(200).json(await this.listStatementUseCase.execute(req.user!.organizationId, query.data));
    });
  };

  public grant = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'conceder créditos', async () => {
      const result = await this.grantCreditsUseCase.execute({
        organizationId: req.user!.organizationId,
        authorId: req.user!.userId,
        amount: req.body.amount,
        note: req.body.note,
      });
      res.status(201).json({ message: 'Créditos concedidos.', ...result });
    });
  };

  /** Erros conhecidos viram 400; o resto, 500 genérico, sem a mensagem interna (C-03). */
  private async handle(res: Response, action: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err: any) {
      if (err instanceof CreditValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error(`Erro ao ${action}:`, err);
      res.status(500).json({ error: `Não foi possível ${action}.` });
    }
  }
}
