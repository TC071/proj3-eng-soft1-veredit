import { Request, Response } from 'express';
import { DatabaseError } from 'pg';
import { RegisterUserUseCase } from '../usecases/RegisterUserUseCase';
import { LoginUseCase } from '../usecases/LoginUseCase';
import { RequestPasswordResetUseCase } from '../usecases/RequestPasswordResetUseCase';
import { ResetPasswordUseCase } from '../usecases/ResetPasswordUseCase';
import { InvalidResetTokenError } from '../domain/InvalidResetTokenError';
import { LogoutUseCase } from '../usecases/LogoutUseCase';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';

/** REQ 02 (S1): a mesma resposta para e-mail cadastrado ou não. */
export const FORGOT_PASSWORD_MESSAGE =
  'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.';

export class IdentityController {
  constructor(
    private readonly registerUserUseCase: RegisterUserUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly logoutUseCase: LogoutUseCase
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
      if (err instanceof DatabaseError) {
        console.error('Erro no login:', err);
        res.status(500).json({ error: 'Não foi possível realizar o login.' });
        return;
      }
      res.status(401).json({ error: err.message });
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
}
