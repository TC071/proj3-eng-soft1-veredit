import { RequestHandler } from 'express';

/**
 * R4 (P3, fecha a D84): a concessão manual fica atrás de CREDITS_MANUAL_GRANT_ENABLED.
 * Desligada (padrão em produção), a rota responde 403 com uma mensagem clara e a compra é o
 * caminho dos créditos. O GrantCreditsUseCase não muda: a trava é só da rota.
 */
export function requireManualGrantEnabled(enabled: boolean): RequestHandler {
  return (_req, res, next) => {
    if (!enabled) {
      res.status(403).json({
        error: 'A concessão manual de créditos está desativada neste ambiente. Use "Comprar créditos".',
        code: 'MANUAL_GRANT_DISABLED',
      });
      return;
    }
    next();
  };
}
