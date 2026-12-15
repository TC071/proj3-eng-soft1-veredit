import { HTTPRequest, HTTPResponse, Page } from 'puppeteer';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';

const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/** Uma requisição da página que a política de URL recusou (e que foi abortada). */
export interface BlockedRequest {
  url: string;
  error: unknown;
  /** Navegação da página principal (e não um recurso ou iframe). */
  isMainNavigation: boolean;
}

/** Uma resposta que veio de um IP interno ou reservado (DNS alterado depois da checagem). */
export interface InternalResponse {
  url: string;
  ip: string;
}

export interface RequestGuardHooks {
  onBlockedRequest?(blocked: BlockedRequest): void;
  onInternalResponse?(response: InternalResponse): void;
}

/**
 * D117: bloqueio de SSRF em toda requisição de uma página do Puppeteer, extraído do
 * `guardRequests` do VideoCaptureStrategy (a cópia do spike, `remote/PuppeteerRequestGuard`, deixa
 * de existir). Cada requisição passa pela ITargetUrlPolicy; esquemas locais (`data:`, `blob:`,
 * `about:`) seguem. O que fazer com um bloqueio é de quem usa: a estratégia de vídeo falha a
 * captura; a sessão remota avisa a tela e sai da página.
 * - S: só decide continuar ou abortar cada requisição e avisa. - D: a regra vem da ITargetUrlPolicy.
 * A captura de tela (ScreenshotCaptureStrategy) mantém o guard próprio, com cache por host, por
 * ordem de não mexer nela (fica para quando a equipe decidir, D117).
 */
export class PuppeteerRequestGuard {
  constructor(
    private readonly urlPolicy: ITargetUrlPolicy,
    private readonly hooks: RequestGuardHooks = {}
  ) {}

  async attach(page: Page): Promise<void> {
    await page.setRequestInterception(true);
    page.on('request', async (request: HTTPRequest) => {
      if (request.isInterceptResolutionHandled()) return;
      const reqUrl = request.url();
      try {
        const parsed = new URL(reqUrl);
        if (LOCAL_SCHEMES.has(parsed.protocol)) {
          await request.continue();
          return;
        }
        await this.urlPolicy.assertAllowed(reqUrl);
        await request.continue();
      } catch (error) {
        let isMainNavigation = false;
        try {
          isMainNavigation = request.isNavigationRequest() && request.frame() === page.mainFrame();
        } catch {
          // página já fechada
        }
        this.hooks.onBlockedRequest?.({ url: reqUrl, error, isMainNavigation });
        await request.abort('blockedbyclient').catch(() => {});
      }
    });

    page.on('response', (response: HTTPResponse) => {
      const ip = response.remoteAddress()?.ip;
      if (!ip || !this.urlPolicy.isBlockedAddress(ip)) return;
      this.hooks.onInternalResponse?.({ url: response.url(), ip });
    });
  }
}
