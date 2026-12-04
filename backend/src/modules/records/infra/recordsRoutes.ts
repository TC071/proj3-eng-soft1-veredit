import { Router } from 'express';
import { RecordsController } from './RecordsController';
import { validateBody } from '../../../shared/infra/validateBody';
import { createRecordSchema, updateRecordAnnotationsSchema } from './recordsSchemas';
import { createAuthMiddleware } from '../../../shared/infra/authMiddleware';
import { IAuthTokenVerifier } from '../../identity/domain/IAuthTokenVerifier';

export function createRecordsRoutes(
  controller: RecordsController,
  tokenVerifier: IAuthTokenVerifier
): Router {
  const router = Router();
  const auth = createAuthMiddleware(tokenVerifier);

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

