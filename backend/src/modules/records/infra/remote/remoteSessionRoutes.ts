import { RequestHandler, Router } from 'express';
import { authorize } from '../../../../shared/infra/authorize';
import { RemoteSessionController } from './RemoteSessionController';

/** D117: rotas do navegador remoto, montadas só com REMOTE_BROWSER_ENABLED ligado. */
export function createRemoteSessionRoutes(controller: RemoteSessionController, auth: RequestHandler): Router {
  const router = Router();
  router.use(auth, authorize('records:capture'));
  router.post('/', controller.open);
  router.delete('/', controller.close);
  router.post('/recording', controller.start);
  router.delete('/recording', controller.stop);
  return router;
}
