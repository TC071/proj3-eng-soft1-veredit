import { RequestHandler, Router } from 'express';
import { CreditsController } from './CreditsController';
import { validateBody } from '../../../shared/infra/validateBody';
import { authorize } from '../../../shared/infra/authorize';
import { grantCreditsSchema } from './creditsSchemas';

/** E-06: /api/credits. Todas exigem login e um papel na organização ativa (D85). */
export function createCreditsRoutes(controller: CreditsController, auth: RequestHandler): Router {
  const router = Router();
  router.use(auth);
  router.get('/wallet', authorize('credits:read'), controller.balance);
  router.get('/wallet/entries', authorize('credits:statement'), controller.statement);
  router.post('/wallet/grants', authorize('credits:grant'), validateBody(grantCreditsSchema), controller.grant);
  return router;
}
