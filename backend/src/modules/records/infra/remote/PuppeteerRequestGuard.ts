import { HTTPRequest, HTTPResponse, Page } from 'puppeteer';
import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';

const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/**
 * Spike D01: bloqueio de SSRF em toda requisição da sessão remota.
 * CÓPIA do `guardRequests` do VideoCaptureStrategy (regra 9: o original não é editado).
 * Diferença: numa sessão ao vivo não há "captura" para falhar; um bloqueio vira aviso, e uma
 * resposta vinda de IP interno (DNS rebinding) leva a página para about:blank.
 * - S: só decide continuar/abortar cada requisição. - D: a regra vem da ITargetUrlPolicy.
 */
export class PuppeteerRequestGuard {
  private blockedCount = 0;

  constructor(
    private readonly urlPolicy: ITargetUrlPolicy,
    private readonly onBlocked: (message: string) => void
  ) {}

  get blocked(): number {
    return this.blockedCount;
  }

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
      } catch {
        this.blockedCount++;
        await request.abort('blockedbyclient').catch(() => {});
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          // Só o host, nunca a URL inteira (pode ter dados do usuário na query)
          this.onBlocked(`Endereço bloqueado pela proteção de rede (${safeHost(reqUrl)}).`);
        }
      }
    });

    page.on('response', (response: HTTPResponse) => {
      const remoteIp = response.remoteAddress()?.ip;
      if (!remoteIp || !this.urlPolicy.isBlockedAddress(remoteIp)) return;
      this.blockedCount++;
      this.onBlocked('Uma resposta veio de uma rede interna; a página foi fechada.');
      page.goto('about:blank').catch(() => {});
    });
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'endereço inválido';
  }
}
