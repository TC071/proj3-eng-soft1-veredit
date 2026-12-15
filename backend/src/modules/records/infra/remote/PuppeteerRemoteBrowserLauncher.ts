import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer';
import { ITargetUrlPolicy } from '../../domain/ITargetUrlPolicy';
import { IRemoteBrowserLauncher } from '../../domain/remote/IRemoteBrowserLauncher';
import { FfmpegFrameRecorder, IFrameRecorder } from './FfmpegFrameRecorder';
import { PuppeteerRemoteBrowserSession } from './PuppeteerRemoteBrowserSession';
import { PuppeteerRequestGuard } from '../PuppeteerRequestGuard';

const ACCEPT_LANGUAGE = 'pt-BR,pt,en-US,en';

export interface PuppeteerRemoteBrowserOptions {
  viewport: { width: number; height: number };
  screencastQuality: number;
  recorderFactory: () => IFrameRecorder;
  /** D117: pasta dos arquivos temporários da gravação (apagados ao parar ou descartar). */
  workDir: string;
  /** D117: tempo máximo de uma gravação (padrão 2 min, como a D98). */
  maxRecordingMs: number;
}

const DEFAULT_OPTIONS: PuppeteerRemoteBrowserOptions = {
  viewport: { width: 1280, height: 720 },
  screencastQuality: 60,
  recorderFactory: () => new FfmpegFrameRecorder(),
  workDir: tmpdir(),
  maxRecordingMs: 120_000,
};

/**
 * D01, D117: abre um Chromium headless com perfil temporário próprio por sessão.
 * Não esconde que é automatizado (D01/D10): sem stealth, sem trocar o user agent.
 * - D: implementa IRemoteBrowserLauncher; os casos de uso não importam Puppeteer.
 * - O: o gravador entra por fábrica (IFrameRecorder), trocável sem mexer aqui.
 */
export class PuppeteerRemoteBrowserLauncher implements IRemoteBrowserLauncher {
  private readonly options: PuppeteerRemoteBrowserOptions;

  constructor(
    private readonly urlPolicy: ITargetUrlPolicy,
    options: Partial<PuppeteerRemoteBrowserOptions> = {}
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  async launch(): Promise<PuppeteerRemoteBrowserSession> {
    const userDataDir = await mkdtemp(join(tmpdir(), 'veridit-remote-'));
    const { viewport } = this.options;
    let browser;
    try {
      browser = await puppeteer.launch({
        headless: true,
        userDataDir,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--lang=pt-BR',
          `--window-size=${viewport.width},${viewport.height}`,
        ],
      });
    } catch (err) {
      await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }

    try {
      const [page] = await browser.pages();
      await page.setViewport(viewport);
      const cdp = await page.createCDPSession();
      await cdp.send('Network.setUserAgentOverride', { userAgent: await browser.userAgent(), acceptLanguage: ACCEPT_LANGUAGE });
      await cdp.send('Emulation.setLocaleOverride', { locale: 'pt-BR' });
      // Downloads ficam desligados: nada do site vai para o disco do servidor
      await cdp.send('Browser.setDownloadBehavior' as any, { behavior: 'deny' } as any).catch(() => {});

      const session = new PuppeteerRemoteBrowserSession(
        browser,
        page,
        cdp,
        userDataDir,
        viewport,
        this.options.recorderFactory,
        this.options.screencastQuality,
        { workDir: this.options.workDir, maxRecordingMs: this.options.maxRecordingMs }
      );
      // D117: o mesmo guard de SSRF das estratégias. Aqui um bloqueio vira aviso na tela; uma
      // resposta de IP interno (DNS rebinding) tira a página do ar
      const guard = new PuppeteerRequestGuard(this.urlPolicy, {
        onBlockedRequest: ({ url, isMainNavigation }) => {
          // Só o host, nunca a URL inteira (pode ter dados do usuário na query)
          if (isMainNavigation) session.emitNotice({ type: 'blocked', message: `Endereço bloqueado pela proteção de rede (${safeHost(url)}).` });
        },
        onInternalResponse: () => {
          session.emitNotice({ type: 'blocked', message: 'Uma resposta veio de uma rede interna; a página foi fechada.' });
          page.goto('about:blank').catch(() => {});
        },
      });
      await guard.attach(page);

      // Diálogos (alert/confirm) travariam a página sem o usuário ver: fecha e avisa
      page.on('dialog', (dialog) => {
        dialog.dismiss().catch(() => {});
        session.emitNotice({ type: 'blocked', message: 'A página abriu um diálogo (alert/confirm), que foi fechado.' });
      });
      // Nova aba (target=_blank, window.open): só existe uma tela; abre o endereço na aba atual
      browser.on('targetcreated', async (target) => {
        if (target.type() !== 'page') return;
        const popup = await target.page().catch(() => null);
        if (!popup || popup === page) return;
        const url = target.url();
        await popup.close().catch(() => {});
        if (url && url !== 'about:blank') await session.dispatch({ type: 'navigate', url }).catch(() => {});
      });

      await session.start();
      return session;
    } catch (err) {
      await browser.close().catch(() => {});
      await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'endereço inválido';
  }
}
