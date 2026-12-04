import { STATUS_CODES } from 'node:http';
import puppeteer, { HTTPRequest, HTTPResponse, Page } from 'puppeteer';
import { ICaptureStrategy, CaptureResult } from '../domain/ICaptureStrategy';
import { ITargetUrlPolicy } from '../domain/ITargetUrlPolicy';
import { TargetUrlNotAllowedError } from '../domain/TargetUrlNotAllowedError';

/** Esquemas que não saem para a rede e podem ser carregados pela página. */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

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
      ],
    });

    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800 });

      const guard = await this.guardRequests(page);

      // Última resposta da página principal: a final depois de redirecionamentos (HTTP ou por JavaScript)
      let mainResponse: HTTPResponse | undefined;
      page.on('response', (candidate) => {
        const request = candidate.request();
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          mainResponse = candidate;
        }
      });

      let serverIp = '127.0.0.1';
      let responseHeaders: Record<string, string> = {};

      let response: HTTPResponse | null;
      try {
        response = await page.goto(url, {
          waitUntil: 'networkidle2',
          timeout: 30000,
        });
      } catch (err) {
        // Navegação abortada pela política: devolve o motivo em vez de net::ERR_BLOCKED_BY_CLIENT
        guard.throwIfBlocked();
        throw new Error(describeNavigationError(err));
      }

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
      };
    } finally {
      await browser.close();
    }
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
