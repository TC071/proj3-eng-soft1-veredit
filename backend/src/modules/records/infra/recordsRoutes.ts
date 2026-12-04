import { RequestHandler, Router } from 'express';
import { RecordsController } from './RecordsController';
import { validateBody } from '../../../shared/infra/validateBody';
import { createRecordSchema, updateRecordAnnotationsSchema } from './recordsSchemas';

export function createRecordsRoutes(
  controller: RecordsController,
  /** C17: validador de JWT com a lista de bloqueio (createAuthMiddleware) */
  auth: RequestHandler
): Router {
  const router = Router();

  router.use(auth);

  router.post('/', validateBody(createRecordSchema), controller.create);
  router.post('/:recordId/capture', controller.capture);
  router.get('/', controller.listByUser);
  router.get('/:recordId', controller.getDetails);
  router.patch('/:recordId', validateBody(updateRecordAnnotationsSchema), controller.updateAnnotations);
  router.get('/:recordId/file', controller.getEvidenceFile);
  router.get('/:recordId/manifest', controller.getManifestFile);

  return router;
}

