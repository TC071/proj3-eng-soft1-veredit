import { RequestHandler, Router } from 'express';
import { RecordsController } from './RecordsController';
import { validateBody } from '../../../shared/infra/validateBody';
import { authorize } from '../../../shared/infra/authorize';
import { receiveScreenshotUpload, receiveVideoUpload } from './videoUploadMiddleware';
import { createRecordSchema, shareRecordSchema, updateRecordAnnotationsSchema } from './recordsSchemas';

export function createRecordsRoutes(
  controller: RecordsController,
  /** C17: validador de JWT com a lista de bloqueio (createAuthMiddleware) */
  auth: RequestHandler
): Router {
  const router = Router();

  router.use(auth);

  // E-04 (ADR 5, D75): cada rota exige uma operação, conferida com o papel na organização ativa
  router.post('/', authorize('records:create'), validateBody(createRecordSchema), controller.create);
  router.post('/:recordId/capture', authorize('records:capture'), controller.capture);
  // D98 (REQ 09, modo cliente): o navegador grava o WebM e o envia; o servidor só ingere e hasheia
  router.post('/:recordId/upload', authorize('records:capture'), receiveVideoUpload, controller.uploadVideo);
  // D118: captura de tela em baixa integridade (quadro da tela do usuário, PNG)
  router.post(
    '/:recordId/upload-screenshot',
    authorize('records:capture'),
    receiveScreenshotUpload,
    controller.uploadScreenshot
  );
  // D116: combinações de tipo e nível disponíveis (antes de /:recordId)
  router.get('/capture-modes', authorize('records:create'), controller.listCaptureModes);
  router.get('/', authorize('records:read'), controller.listByUser);
  router.get('/:recordId', authorize('records:read'), controller.getDetails);
  router.patch(
    '/:recordId',
    authorize('records:annotate'),
    validateBody(updateRecordAnnotationsSchema),
    controller.updateAnnotations
  );
  router.get('/:recordId/file', authorize('records:read'), controller.getEvidenceFile);
  router.get('/:recordId/manifest', authorize('records:read'), controller.getManifestFile);
  router.get('/:recordId/report', authorize('records:read'), controller.getReport);
  router.get('/:recordId/zip', authorize('records:read'), controller.getZip);

  // E-08 (N2, ADR 11): compartilhamento explícito de evidências
  router.get('/:recordId/shares', authorize('records:share'), controller.listShares);
  router.post('/:recordId/shares', authorize('records:share'), validateBody(shareRecordSchema), controller.shareRecord);
  router.delete('/:recordId/shares/:shareId', authorize('records:share'), controller.revokeShare);

  return router;
}

