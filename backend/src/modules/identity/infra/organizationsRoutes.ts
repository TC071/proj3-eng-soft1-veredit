import { RequestHandler, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { OrganizationsController } from './OrganizationsController';
import { validateBody } from '../../../shared/infra/validateBody';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import {
  addMemberSchema,
  changeMemberRoleSchema,
  createOrganizationSchema,
  renameOrganizationSchema,
} from './identitySchemas';

/**
 * D67: adicionar membro diz se o e-mail tem conta. Para limitar varreduras, no máximo
 * 30 adições por usuário a cada 15 minutos (contadas pelo usuário do token, não pelo IP).
 */
function createAddMemberLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => (req as AuthenticatedRequest).user!.userId,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Muitas adições de membros em pouco tempo. Aguarde alguns minutos e tente de novo.',
        code: 'TOO_MANY_REQUESTS',
      });
    },
  });
}

/** E-02: /api/identity/organizations. Todas as rotas exigem login. */
export function createOrganizationsRoutes(controller: OrganizationsController, auth: RequestHandler): Router {
  const router = Router();
  router.use(auth);
  router.post('/', validateBody(createOrganizationSchema), controller.create);
  router.get('/', controller.listMine);
  router.patch('/:organizationId', validateBody(renameOrganizationSchema), controller.rename);
  router.get('/:organizationId/members', controller.listMembers);
  router.post('/:organizationId/members', createAddMemberLimiter(), validateBody(addMemberSchema), controller.addMember);
  router.patch('/:organizationId/members/:userId', validateBody(changeMemberRoleSchema), controller.changeRole);
  router.delete('/:organizationId/members/:userId', controller.removeMember);
  return router;
}
