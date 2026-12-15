import { Request, Response, NextFunction } from 'express';
import { IAuthTokenVerifier } from '../../modules/identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from '../../modules/identity/domain/ITokenRevocationList';
import { AuthenticatedUser } from '../../modules/identity/domain/TokenPayload';
import { authenticateAccessToken } from './authenticateAccessToken';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/**
 * C17: Validador de Token JWT
 * Middleware compartilhado que valida o JWT recebido no cabeçalho Authorization (ADR 2 e 5).
 *
 * E-10 (REQ 04): além da assinatura e da validade, confere se o token não está na lista de
 * bloqueio (logout) nem é de antes de uma redefinição de senha do usuário (D57).
 * E-03 (D71): a mesma consulta devolve o papel ATUAL na organização ativa do token, que vai
 * em req.user.organizationRole (null se a pessoa não é mais membro, D72: não é 401).
 * Essa é a única consulta por requisição, por chave primária. Se a lista
 * não puder ser consultada, a requisição é recusada (503): na dúvida, um token revogado não passa.
 */
export function createAuthMiddleware(tokenVerifier: IAuthTokenVerifier, revocationList: ITokenRevocationList) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      res.status(401).json({ error: 'Token de autenticação não fornecido.' });
      return;
    }

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      res.status(401).json({ error: 'Formato do cabeçalho de autenticação inválido.' });
      return;
    }

    // D117: a mesma regra do canal WebSocket do navegador remoto (authenticateAccessToken)
    const check = await authenticateAccessToken(tokenVerifier, revocationList, parts[1]);
    if (!check.ok) {
      if (check.reason === 'invalid') {
        res.status(401).json({ error: 'Token inválido ou expirado.' });
      } else if (check.reason === 'revoked') {
        res.status(401).json({ error: 'Sessão encerrada. Entre novamente.' });
      } else {
        const err = check.error as any;
        console.error('Erro ao consultar a lista de bloqueio de tokens:', err?.message ?? err);
        res.status(503).json({ error: 'Não foi possível validar a sessão. Tente novamente.' });
      }
      return;
    }

    req.user = check.user;
    next();
  };
}
