import { Request, Response, NextFunction } from 'express';
import { IAuthTokenVerifier } from '../../modules/identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from '../../modules/identity/domain/ITokenRevocationList';
import { VerifiedToken } from '../../modules/identity/domain/TokenPayload';

export interface AuthenticatedRequest extends Request {
  user?: VerifiedToken;
}

/**
 * C17: Validador de Token JWT
 * Middleware compartilhado que valida o JWT recebido no cabeçalho Authorization (ADR 2 e 5).
 *
 * E-10 (REQ 04): além da assinatura e da validade, confere se o token não está na lista de
 * bloqueio (logout) nem foi emitido antes de uma redefinição de senha do usuário (D48).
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

    const token = tokenVerifier.verifyToken(parts[1]);
    if (!token) {
      res.status(401).json({ error: 'Token inválido ou expirado.' });
      return;
    }

    try {
      if (await revocationList.isRevoked(token)) {
        res.status(401).json({ error: 'Sessão encerrada. Entre novamente.' });
        return;
      }
    } catch (err: any) {
      console.error('Erro ao consultar a lista de bloqueio de tokens:', err?.message ?? err);
      res.status(503).json({ error: 'Não foi possível validar a sessão. Tente novamente.' });
      return;
    }

    req.user = token;
    next();
  };
}
