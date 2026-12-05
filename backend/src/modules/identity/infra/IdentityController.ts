import { Request, Response } from 'express';
import { DatabaseError } from 'pg';
import { RegisterUserUseCase } from '../usecases/RegisterUserUseCase';
import { LoginUseCase } from '../usecases/LoginUseCase';
import { RequestPasswordResetUseCase } from '../usecases/RequestPasswordResetUseCase';
import { ResetPasswordUseCase } from '../usecases/ResetPasswordUseCase';
import { InvalidResetTokenError } from '../domain/InvalidResetTokenError';
import { LogoutUseCase } from '../usecases/LogoutUseCase';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { GetSessionUseCase } from '../usecases/GetSessionUseCase';
import { SwitchOrganizationUseCase } from '../usecases/SwitchOrganizationUseCase';
import { OrganizationNotFoundError, SessionEndedError } from '../domain/OrganizationErrors';
import { InvalidCredentialsError } from '../domain/InvalidCredentialsError';
import { ID_PATTERN } from './ids';

/** REQ 02 (S1): a mesma resposta para e-mail cadastrado ou não. */
export const FORGOT_PASSWORD_MESSAGE =
  'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.';

export class IdentityController {
  constructor(
    private readonly registerUserUseCase: RegisterUserUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getSessionUseCase: GetSessionUseCase,
    private readonly switchOrganizationUseCase: SwitchOrganizationUseCase
  ) {}

  public register = async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, email, password, accountType, cpf, oab } = req.body;
      const user = await this.registerUserUseCase.execute({
        name,
        email,
        password,
        accountType,
        cpf,
        oab,
      });

      res.status(201).json({
        message: 'Usuário cadastrado com sucesso.',
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          accountType: user.accountType,
        },
      });
    } catch (err: any) {
      // C-03: erro do Postgres nunca vai para o cliente
      if (err instanceof DatabaseError) {
        const duplicated = err.code === '23505'; // unique_violation (cadastros simultâneos)
        if (!duplicated) console.error('Erro no cadastro:', err);
        res.status(duplicated ? 400 : 500).json({
          error: duplicated ? 'E-mail ou CPF já cadastrado no sistema.' : 'Não foi possível concluir o cadastro.',
        });
        return;
      }
      res.status(400).json({ error: err.message });
    }
  };

  public login = async (req: Request, res: Response): Promise<void> => {
    try {
      const { email, password } = req.body;
      const result = await this.loginUseCase.execute({ email, password });
      res.status(200).json(result);
    } catch (err: any) {
      if (err instanceof InvalidCredentialsError) {
        res.status(401).json({ error: err.message });
        return;
      }
      // C-03: qualquer outro erro (banco, usuário sem organização pessoal, bug) não vira
      // "credenciais inválidas" nem expõe a mensagem interna
      console.error('Erro no login:', err);
      res.status(500).json({ error: 'Não foi possível realizar o login.' });
    }
  };

  /**
   * REQ 02: pedido do link de redefinição.
   * Responde 202 ANTES de processar o pedido: assim o tempo de resposta também não revela
   * se o e-mail está cadastrado (S1). Erros do processamento ficam só no log, sem o e-mail.
   */
  public forgotPassword = async (req: Request, res: Response): Promise<void> => {
    res.status(202).json({ message: FORGOT_PASSWORD_MESSAGE });
    try {
      await this.requestPasswordResetUseCase.execute({ email: req.body.email, requestedIp: req.ip });
    } catch (err: any) {
      console.error('Erro ao processar um pedido de redefinição de senha:', err?.message ?? err);
    }
  };

  /** REQ 02: nova senha a partir do link recebido por e-mail. */
  public resetPassword = async (req: Request, res: Response): Promise<void> => {
    try {
      const { token, password } = req.body;
      await this.resetPasswordUseCase.execute({ token, newPassword: password });
      res.status(200).json({ message: 'Senha alterada com sucesso. Entre com a nova senha.' });
    } catch (err: any) {
      if (err instanceof InvalidResetTokenError) {
        res.status(400).json({ error: err.message, code: err.code });
        return;
      }
      // C-03: erro do Postgres (ou qualquer outro inesperado) nunca vai para o cliente
      console.error('Erro ao redefinir a senha:', err?.message ?? err);
      res.status(500).json({ error: 'Não foi possível redefinir a senha. Tente novamente.' });
    }
  };

  /** REQ 04 (E-10): sair do sistema. O token da requisição deixa de valer na hora. */
  public logout = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      await this.logoutUseCase.execute(req.user!);
      res.status(204).send();
    } catch (err: any) {
      console.error('Erro no logout:', err?.message ?? err);
      res.status(500).json({ error: 'Não foi possível encerrar a sessão. Tente novamente.' });
    }
  };

  /** E-03 (D74): a sessão atual, com o papel atual na organização ativa. */
  public session = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      res.status(200).json(await this.getSessionUseCase.execute(req.user!));
    } catch (err: any) {
      console.error('Erro ao ler a sessão:', err?.message ?? err);
      res.status(500).json({ error: 'Não foi possível ler a sessão. Tente novamente.' });
    }
  };

  /** E-03 (D73): troca a organização ativa; devolve um token novo e revoga o do pedido. */
  public switchOrganization = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const { organizationId } = req.body;
      if (!ID_PATTERN.test(organizationId)) throw new OrganizationNotFoundError();
      res.status(200).json(await this.switchOrganizationUseCase.execute(req.user!, organizationId));
    } catch (err: any) {
      if (err instanceof OrganizationNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      if (err instanceof SessionEndedError) {
        res.status(401).json({ error: err.message });
        return;
      }
      console.error('Erro ao trocar de organização:', err?.message ?? err);
      res.status(500).json({ error: 'Não foi possível trocar de organização. Tente novamente.' });
    }
  };
}
