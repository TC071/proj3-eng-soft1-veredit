import { RequestHandler, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { IdentityController } from './IdentityController';
import { validateBody } from '../../../shared/infra/validateBody';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  switchOrganizationSchema,
} from './identitySchemas';

/**
 * REQ 02 (S7): no máximo 10 pedidos por IP a cada 15 minutos, somando as duas rotas de
 * recuperação de senha. Evita usar o Veridit para inundar a caixa de alguém e tentar tokens.
 * O limite por e-mail (3 por hora) fica no RequestPasswordResetUseCase.
 */
function createPasswordRecoveryLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Muitas tentativas de recuperação de senha. Aguarde alguns minutos e tente de novo.',
        code: 'TOO_MANY_REQUESTS',
      });
    },
  });
}

export function createIdentityRoutes(controller: IdentityController, auth: RequestHandler): Router {
  const router = Router();
  router.post('/register', validateBody(registerSchema), controller.register);
  router.post('/login', validateBody(loginSchema), controller.login);
  // REQ 04 (E-10): revoga o token da própria requisição
  router.post('/logout', auth, controller.logout);
  // E-03: sessão atual e troca da organização ativa
  router.get('/session', auth, controller.session);
  router.post('/session/organization', auth, validateBody(switchOrganizationSchema), controller.switchOrganization);

  const passwordRecoveryLimiter = createPasswordRecoveryLimiter();
  router.post('/password/forgot', passwordRecoveryLimiter, validateBody(forgotPasswordSchema), controller.forgotPassword);
  router.post('/password/reset', passwordRecoveryLimiter, validateBody(resetPasswordSchema), controller.resetPassword);
  return router;
}
