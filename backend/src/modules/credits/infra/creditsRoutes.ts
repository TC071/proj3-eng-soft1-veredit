import { RequestHandler, Router } from 'express';
import { CreditsController } from './CreditsController';
import { PurchasesController } from './PurchasesController';
import { validateBody } from '../../../shared/infra/validateBody';
import { authorize } from '../../../shared/infra/authorize';
import { createPurchaseSchema, grantCreditsSchema } from './creditsSchemas';
import { requireManualGrantEnabled } from './requireManualGrantEnabled';

/**
 * E-06 + R4: /api/credits. Todas exigem login e um papel na organização ativa (D85).
 * Compras (REQ 05 e 06): criar e listar só o administrador (credits:purchase, credits:statement);
 * consultar, confirmar e cancelar, o comprador ou um administrador (conferido no caso de uso; os
 * outros membros recebem 404).
 */
export function createCreditsRoutes(
  controller: CreditsController,
  purchases: PurchasesController,
  auth: RequestHandler,
  options: { manualGrantEnabled: boolean }
): Router {
  const router = Router();
  router.use(auth);
  router.get('/wallet', authorize('credits:read'), controller.balance);
  router.get('/wallet/entries', authorize('credits:statement'), controller.statement);
  router.post(
    '/wallet/grants',
    authorize('credits:grant'),
    requireManualGrantEnabled(options.manualGrantEnabled),
    validateBody(grantCreditsSchema),
    controller.grant
  );

  router.get('/packages', authorize('credits:read'), purchases.packages);
  router.post('/purchases', authorize('credits:purchase'), validateBody(createPurchaseSchema), purchases.create);
  router.get('/purchases', authorize('credits:statement'), purchases.list);
  router.get('/purchases/:id', authorize('credits:read'), purchases.show);
  router.post('/purchases/:id/confirm', authorize('credits:read'), purchases.confirm);
  router.post('/purchases/:id/cancel', authorize('credits:read'), purchases.cancel);
  return router;
}
