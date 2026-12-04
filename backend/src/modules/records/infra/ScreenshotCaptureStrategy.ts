import { STATUS_CODES } from 'node:http';
import puppeteer, { HTTPRequest, HTTPResponse, Page } from 'puppeteer';
import { ICaptureStrategy, CaptureResult } from '../domain/ICaptureStrategy';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';

/** Esquemas que não saem para a rede e podem ser carregados pela página. */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/** Tempos e limites da captura (C-07). */
const NAVIGATION_TIMEOUT_MS = 30_000; // até o HTML principal chegar (DOMContentLoaded)
const LOAD_TIMEOUT_MS = 15_000; // espera pelo evento load; se não vier, segue assim mesmo
const NETWORK_IDLE_TIMEOUT_MS = 5_000; // espera a rede silenciar; páginas que nunca param não travam a captura
const IMAGES_TIMEOUT_MS = 5_000; // espera as imagens que começaram a carregar na rolagem
const SCROLL_MAX_HEIGHT_PX = 30_000; // limite para páginas com rolagem infinita
const SCROLL_MAX_TIME_MS = 15_000;
// Lista sem pesos: o Chrome acrescenta os q=... sozinho no cabeçalho Accept-Language
const ACCEPT_LANGUAGE = 'pt-BR,pt,en-US,en';
/** Cabeçalhos enviados que não vão para o manifesto: podem conter sessão ou credenciais (D01). */
const PRIVATE_REQUEST_HEADERS = new Set(['cookie', 'authorization', 'proxy-authorization']);

/** Erros de rede do Chrome traduzidos para o motivo mostrado ao usuário (D10). */
const NAVIGATION_ERRORS: Array<[RegExp, string]> = [
  [/ERR_NAME_NOT_RESOLVED/, 'Não foi possível encontrar o endereço (falha de DNS).'],
  [/ERR_CONNECTION_REFUSED/, 'O servidor da página recusou a conexão.'],
  [/ERR_CONNECTION_(RESET|CLOSED|TIMED_OUT)|ERR_TIMED_OUT/, 'A conexão com o servidor da página caiu ou não respondeu.'],
  [/ERR_CERT_|ERR_SSL_/, 'O certificado HTTPS da página é inválido.'],
  [/ERR_TOO_MANY_REDIRECTS/, 'A página entrou num ciclo de redirecionamentos.'],
  [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/, 'O servidor do Veridit está sem acesso à internet.'],
];

function describeNavigationError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof Error && err.name === 'TimeoutError') {
    return 'A página demorou demais para carregar (tempo esgotado).';
  }
  const known = NAVIGATION_ERRORS.find(([pattern]) => pattern.test(message));
  return known ? `${known[1]} (${message.split(' at ')[0]})` : message;
}

/**
 * Estratégia de captura do tipo SCREENSHOT (REQ 11), implementada com Puppeteer.
 * - O (Open/Closed): novos tipos de captura (ex.: VideoCaptureStrategy) implementam
 *   ICaptureStrategy sem alterar o CaptureEvidenceUseCase.
 *
 * Proteção contra SSRF (C11, ADR 3): toda requisição do navegador, incluindo redirecionamentos,
 * iframes e recursos da página, passa pela ITargetUrlPolicy antes de sair. Depois da carga, o IP
 * que respondeu cada requisição é conferido de novo, o que cobre DNS que muda entre a checagem e o acesso.
 */
export class ScreenshotCaptureStrategy implements ICaptureStrategy {
  constructor(private readonly urlPolicy: ITargetUrlPolicy) {}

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
      const viewport = { width: 1280, height: 800 };
      await page.setViewport(viewport);
      const userAgent = await browser.userAgent();
      // Idioma pt-BR (C-07): cabeçalho Accept-Language, navigator.language e formatos do Intl.
      // O User-Agent é repassado sem mudança (continua "HeadlessChrome"): o Veridit não esconde
      // que é automatizado (D10).
      const cdp = await page.createCDPSession();
      await cdp.send('Network.setUserAgentOverride', {
        userAgent,
        acceptLanguage: ACCEPT_LANGUAGE,
      });
      await cdp.send('Emulation.setLocaleOverride', { locale: 'pt-BR' });

      const guard = await this.guardRequests(page);

      // Última resposta da página principal: a final depois de redirecionamentos (HTTP ou por JavaScript)
      let mainResponse: HTTPResponse | undefined;
      page.on('response', (candidate) => {
        const request = candidate.request();
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          mainResponse = candidate;
        }
      });

      let serverIp: string | undefined; // sem valor inventado: o manifesto não deve registrar um IP falso
      let responseHeaders: Record<string, string> = {};

      let response: HTTPResponse | null;
      try {
        // Não depende de a rede silenciar (networkidle2 estourava 30 s em sites que nunca param):
        // espera só o HTML principal e, depois, o load e a rede com limites próprios
        response = await page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: NAVIGATION_TIMEOUT_MS,
        });
      } catch (err) {
        // Navegação abortada pela política: devolve o motivo em vez de net::ERR_BLOCKED_BY_CLIENT
        guard.throwIfBlocked();
        throw new Error(describeNavigationError(err));
      }

      guard.throwIfBlocked();
      await this.waitForPageToSettle(page);
      guard.throwIfBlocked();
      response = mainResponse ?? response;

      if (response) {
        responseHeaders = response.headers();
        const remoteAddress = response.remoteAddress();
        if (remoteAddress && remoteAddress.ip) {
          serverIp = remoteAddress.ip;
        }
      }

      // Captura da tela da página (PNG)
      const screenshot = await page.screenshot({
        fullPage: true,
        type: 'png',
      });

      guard.throwIfBlocked();

      const buffer = Buffer.isBuffer(screenshot) ? screenshot : Buffer.from(screenshot);

      return {
        buffer,
        serverIp,
        httpHeaders: responseHeaders,
        capturedAt: new Date(),
        mimeType: 'image/png',
        httpStatus: response?.status(),
        // HTTP/2 não tem frase de motivo: usa a frase padrão do código (ex.: 404 → Not Found)
        httpStatusText: response ? response.statusText() || STATUS_CODES[response.status()] : undefined,
        finalUrl: page.url(),
        browser: { userAgent, viewport },
        requestHeaders: response
          ? Object.fromEntries(
              Object.entries(response.request().headers()).filter(([name]) => !PRIVATE_REQUEST_HEADERS.has(name.toLowerCase()))
            )
          : undefined,
      };
    } finally {
      await browser.close();
    }
  }

  /**
   * Prepara a página para o print (C-07):
   * 1. espera o evento load (até LOAD_TIMEOUT_MS);
   * 2. rola até o fim, em passos de uma tela, para carregar imagens e blocos sob demanda (lazy loading);
   * 3. espera a rede silenciar e as imagens terminarem, com limite: se não acontecer, captura assim mesmo;
   * 4. volta ao topo, para o cabeçalho fixo aparecer na posição normal.
   */
  private async waitForPageToSettle(page: Page): Promise<void> {
    await page
      .waitForFunction(() => document.readyState === 'complete', { timeout: LOAD_TIMEOUT_MS })
      .catch(() => undefined);

    await page
      .evaluate(
        async (maxHeight: number, maxTime: number) => {
          const started = Date.now();
          const step = Math.max(window.innerHeight - 100, 200);
          let position = 0;
          while (Date.now() - started < maxTime) {
            const pageHeight = Math.min(document.documentElement.scrollHeight, maxHeight);
            if (position + window.innerHeight >= pageHeight) break;
            position += step;
            window.scrollTo(0, position);
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        },
        SCROLL_MAX_HEIGHT_PX,
        SCROLL_MAX_TIME_MS
      )
      .catch(() => undefined); // página navegou durante a rolagem: segue com o que tem

    await page.waitForNetworkIdle({ idleTime: 500, timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => undefined);

    await page
      .evaluate(
        (timeout: number) =>
          Promise.race([
            Promise.all(
              Array.from(document.images)
                .filter((image) => !image.complete)
                .map(
                  (image) =>
                    new Promise((resolve) => {
                      image.addEventListener('load', resolve, { once: true });
                      image.addEventListener('error', resolve, { once: true });
                    })
                )
            ),
            new Promise((resolve) => setTimeout(resolve, timeout)),
          ]),
        IMAGES_TIMEOUT_MS
      )
      .catch(() => undefined);

    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  /**
   * Intercepta as requisições da página e bloqueia as que vão para endereços internos.
   * - Navegação da página principal (inclusive redirecionamento) bloqueada: a captura falha.
   * - Recurso ou iframe bloqueado: só ele deixa de carregar, e a captura segue.
   * - Resposta vinda de um IP interno (DNS alterado depois da checagem): a captura falha.
   */
  private async guardRequests(page: Page) {
    const hostChecks = new Map<string, Promise<void>>();
    let blockedNavigation: TargetUrlNotAllowedError | undefined;
    let internalResponse: string | undefined;

    const checkUrl = (requestUrl: string): Promise<void> => {
      let key = requestUrl;
      try {
        const parsed = new URL(requestUrl);
        key = `${parsed.protocol}//${parsed.host}`;
      } catch {
        // URL que nem é válida: a política recusa com a mensagem adequada
      }
      let check = hostChecks.get(key);
      if (!check) {
        check = this.urlPolicy.assertAllowed(requestUrl);
        check.catch(() => undefined); // evita "unhandled rejection" enquanto está em cache
        hostChecks.set(key, check);
      }
      return check;
    };

    const onRequest = async (request: HTTPRequest): Promise<void> => {
      const requestUrl = request.url();
      const scheme = requestUrl.slice(0, requestUrl.indexOf(':') + 1).toLowerCase();

      try {
        if (!LOCAL_SCHEMES.has(scheme)) await checkUrl(requestUrl);
      } catch (err) {
        const isMainNavigation = request.isNavigationRequest() && request.frame() === page.mainFrame();
        if (isMainNavigation && !blockedNavigation) {
          const reason = err instanceof Error ? err.message : String(err);
          blockedNavigation = new TargetUrlNotAllowedError(
            request.redirectChain().length > 0
              ? `A página redirecionou para um endereço que não pode ser capturado. ${reason}`
              : reason
          );
        }
        await request.abort('blockedbyclient').catch(() => undefined);
        return;
      }
      await request.continue().catch(() => undefined);
    };

    await page.setRequestInterception(true);
    page.on('request', (request) => {
      void onRequest(request);
    });
    page.on('response', (response) => {
      const ip = response.remoteAddress()?.ip;
      if (ip && !internalResponse && this.urlPolicy.isBlockedAddress(ip)) {
        internalResponse = `${new URL(response.url()).host} (${ip})`;
      }
    });

    return {
      throwIfBlocked: (): void => {
        if (blockedNavigation) throw blockedNavigation;
        if (internalResponse) {
          throw new TargetUrlNotAllowedError(
            `Durante a captura, a página recebeu conteúdo de um endereço interno ou reservado: ${internalResponse}.`
          );
        }
      },
    };
  }
}
