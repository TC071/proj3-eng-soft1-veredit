import { NextFunction, RequestHandler, Response } from 'express';
import { AuthenticatedRequest } from './authMiddleware';
import { can, Operation } from '../../modules/identity/domain/Permissions';

/** Mensagens de recusa por operação, para dizer o que falta (D76). */
const FORBIDDEN_MESSAGES: Record<Operation, string> = {
  'members:manage': 'Só o administrador da organização gerencia os membros.',
  'organizations:manage': 'Só o administrador pode editar esta organização.',
  'records:create': 'Seu papel nesta organização não permite criar registros.',
  'records:capture': 'Seu papel nesta organização não permite capturar registros.',
  'records:annotate': 'Seu papel nesta organização não permite editar registros.',
  'records:read': 'Seu papel nesta organização não permite consultar registros.',
  'records:share': 'Seu papel nesta organização não permite compartilhar registros.',
  'credits:read': 'Seu papel nesta organização não permite consultar o saldo.',
  'credits:statement': 'Só o administrador da organização vê o extrato de créditos.',
  'credits:grant': 'Só o administrador da organização concede créditos.',
  'credits:purchase': 'Só o administrador da organização compra créditos.',
};

/**
 * E-04 (ADR 5, D75 e D76): exige que o papel na organização ATIVA permita a operação.
 * Vai depois do `auth` (C17), que já pôs em req.user.organizationRole o papel lido do banco
 * neste pedido (D71): aqui não há consulta nova.
 * - Papel nulo (a pessoa saiu da organização ativa, D72): 403 ORGANIZATION_ACCESS_ENDED.
 * - Papel sem a permissão: 403 FORBIDDEN_OPERATION.
 */
export function authorize(operation: Operation): RequestHandler {
  return (req, res: Response, next: NextFunction): void => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) {
      // Erro de montagem das rotas: o `auth` não rodou antes
      console.error(`authorize('${operation}') usado sem o middleware de autenticação antes.`);
      res.status(500).json({ error: 'Erro interno do servidor.' });
      return;
    }
    if (user.organizationRole === null) {
      res.status(403).json({
        error: 'Você não faz mais parte desta organização. Troque para outra organização para continuar.',
        code: 'ORGANIZATION_ACCESS_ENDED',
      });
      return;
    }
    if (!can(user.organizationRole, operation)) {
      res.status(403).json({ error: FORBIDDEN_MESSAGES[operation], code: 'FORBIDDEN_OPERATION' });
      return;
    }
    next();
  };
}
