import { STATUS_CODES } from 'node:http';
import puppeteer, { HTTPRequest, HTTPResponse, Page } from 'puppeteer';
import { ICaptureStrategy, CaptureResult } from '../domain/ICaptureStrategy';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';

const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);
const NAVIGATION_TIMEOUT_MS = 30_000;
const RECORDING_MAX_DURATION_MS = 10_000;
const SCROLL_STEP_DELAY_MS = 600;
const ACCEPT_LANGUAGE = 'pt-BR,pt,en-US,en';
const PRIVATE_REQUEST_HEADERS = new Set(['cookie', 'authorization', 'proxy-authorization']);

/**
 * REQ 09 (C11, ADR 3, SOLID — Open/Closed e Liskov):
 * Estratégia de captura do tipo VIDEO, implementando ICaptureStrategy com Puppeteer.
 *
 * - Grava a navegação da página em WebM via `page.screencast({ format: 'webm' })`.
 * - Aplica a mesma proteção contra SSRF (ITargetUrlPolicy) em todas as requisições e IPs remotos.
 * - Limita o tempo máximo de gravação (tática de escalabilidade) para evitar sessões infinitas.
 */
export class VideoCaptureStrategy implements ICaptureStrategy {
  constructor(
    private readonly urlPolicy: ITargetUrlPolicy,
    private readonly maxDurationMs: number = RECORDING_MAX_DURATION_MS
  ) {}

  public async capture(url: string): Promise<CaptureResult> {
    const browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--lang=pt-BR',
      ],
    });

    try {
      const page = await browser.newPage();
      const viewport = { width: 1280, height: 720 };
      await page.setViewport(viewport);
      const userAgent = await browser.userAgent();

      const cdp = await page.createCDPSession();
      await cdp.send('Network.setUserAgentOverride', {
        userAgent,
        acceptLanguage: ACCEPT_LANGUAGE,
      });
      await cdp.send('Emulation.setLocaleOverride', { locale: 'pt-BR' });

      const guard = await this.guardRequests(page);

      let mainResponse: HTTPResponse | undefined;
      page.on('response', (candidate) => {
        const request = candidate.request();
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          mainResponse = candidate;
        }
      });

      const recorder = await page.screencast();
      const chunks: Buffer[] = [];
      recorder.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      let response: HTTPResponse | null;
      try {
        response = await page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: NAVIGATION_TIMEOUT_MS,
        });
      } catch (err) {
        await recorder.stop().catch(() => {});
        guard.throwIfBlocked();
        throw err;
      }

      guard.throwIfBlocked();
      await this.recordNavigationScroll(page);
      guard.throwIfBlocked();

      await recorder.stop();

      response = mainResponse ?? response;
      let serverIp: string | undefined;
      let responseHeaders: Record<string, string> = {};
      if (response) {
        responseHeaders = response.headers();
        const remoteAddress = response.remoteAddress();
        if (remoteAddress && remoteAddress.ip) {
          serverIp = remoteAddress.ip;
        }
      }

      const httpStatus = response?.status();
      const httpStatusText =
        response?.statusText() || (httpStatus !== undefined ? STATUS_CODES[httpStatus] : undefined);

      const requestHeaders: Record<string, string> = {};
      if (response) {
        for (const [key, value] of Object.entries(response.request().headers())) {
          if (!PRIVATE_REQUEST_HEADERS.has(key.toLowerCase())) {
            requestHeaders[key] = value;
          }
        }
      }

      return {
        buffer: Buffer.concat(chunks),
        serverIp,
        httpStatus,
        httpStatusText,
        finalUrl: page.url(),
        browser: { userAgent, viewport },
        requestHeaders,
        httpHeaders: responseHeaders,
        capturedAt: new Date(),
        mimeType: 'video/webm',
      };
    } finally {
      await browser.close();
    }
  }

  /** Percorre a página gradualmente durante a gravação respeitando o tempo máximo configurado. */
  private async recordNavigationScroll(page: Page): Promise<void> {
    const deadline = Date.now() + this.maxDurationMs;
    const step = 480;
    let scrolled = 0;

    while (Date.now() < deadline) {
      const { scrollHeight, scrollY, innerHeight } = await page.evaluate(() => ({
        scrollHeight: document.body?.scrollHeight || 0,
        scrollY: window.scrollY,
        innerHeight: window.innerHeight,
      }));
      if (scrollY + innerHeight >= scrollHeight || scrolled > 12_000) break;
      await page.evaluate((y) => window.scrollBy(0, y), step);
      scrolled += step;
      await new Promise((resolve) => setTimeout(resolve, SCROLL_STEP_DELAY_MS));
    }

    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  private async guardRequests(page: Page): Promise<{ throwIfBlocked: () => void }> {
    let blockedError: TargetUrlNotAllowedError | null = null;
    const recordBlock = (err: unknown) => {
      if (!blockedError && err instanceof TargetUrlNotAllowedError) blockedError = err;
    };

    await page.setRequestInterception(true);
    page.on('request', async (request: HTTPRequest) => {
      const reqUrl = request.url();
      try {
        const parsed = new URL(reqUrl);
        if (LOCAL_SCHEMES.has(parsed.protocol)) {
          await request.continue();
          return;
        }
        await this.urlPolicy.assertAllowed(reqUrl);
        await request.continue();
      } catch (err) {
        recordBlock(err);
        await request.abort('blockedbyclient').catch(() => {});
      }
    });

    page.on('response', (response: HTTPResponse) => {
      const remoteIp = response.remoteAddress()?.ip;
      if (!remoteIp) return;
      if (this.urlPolicy.isBlockedAddress(remoteIp)) {
        recordBlock(new TargetUrlNotAllowedError('Endereço de destino não permitido.'));
      }
    });

    return {
      throwIfBlocked: () => {
        if (blockedError) throw blockedError;
      },
    };
  }
}
