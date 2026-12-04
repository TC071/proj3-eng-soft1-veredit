import { Router } from 'express';
import { IdentityController } from './IdentityController';
import { validateBody } from '../../../shared/infra/validateBody';
import { loginSchema, registerSchema } from './identitySchemas';

export function createIdentityRoutes(controller: IdentityController): Router {
  const router = Router();
  router.post('/register', validateBody(registerSchema), controller.register);
  router.post('/login', validateBody(loginSchema), controller.login);
  return router;
}

