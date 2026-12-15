import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { PuppeteerRequestGuard } from '../../src/modules/records/infra/PuppeteerRequestGuard';
import { TargetUrlNotAllowedError } from '../../src/modules/records/domain/TargetUrlNotAllowedError';

/** D117: guard de SSRF compartilhado pela estratégia de vídeo e pelo navegador remoto. */

function fakePage() {
  const page: any = new EventEmitter();
  const main = {};
  page.mainFrame = () => main;
  page.setRequestInterception = async (on: boolean) => {
    page.intercepting = on;
  };
  page.request = (url: string, navigation = false) => {
    const req = {
      outcome: '' as string,
      url: () => url,
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => navigation,
      frame: () => main,
      continue: async () => {
        req.outcome = 'continue';
      },
      abort: async () => {
        req.outcome = 'abort';
      },
    };
    page.emit('request', req);
    return req;
  };
  return page;
}

const policy = {
  assertAllowed: async (url: string) => {
    if (url.includes('10.0.0.1')) throw new TargetUrlNotAllowedError('interno');
  },
  isBlockedAddress: (ip: string) => ip.startsWith('10.'),
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('PuppeteerRequestGuard (D117)', () => {
  it('deixa passar o permitido e os esquemas locais; aborta e avisa o bloqueado', async () => {
    const blocked: any[] = [];
    const page = fakePage();
    await new PuppeteerRequestGuard(policy, { onBlockedRequest: (b) => blocked.push(b) }).attach(page);
    expect(page.intercepting).toBe(true);
    const ok = page.request('https://github.com/');
    const local = page.request('data:image/png;base64,AAAA');
    const bad = page.request('http://10.0.0.1/admin', true);
    await tick();
    expect([ok.outcome, local.outcome, bad.outcome]).toEqual(['continue', 'continue', 'abort']);
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ url: 'http://10.0.0.1/admin', isMainNavigation: true });
    expect(blocked[0].error).toBeInstanceOf(TargetUrlNotAllowedError);
  });

  it('avisa a resposta vinda de IP interno (DNS alterado depois da checagem)', async () => {
    const internal: any[] = [];
    const page = fakePage();
    await new PuppeteerRequestGuard(policy, { onInternalResponse: (r) => internal.push(r) }).attach(page);
    page.emit('response', { url: () => 'https://a.com/', remoteAddress: () => ({ ip: '8.8.8.8' }) });
    page.emit('response', { url: () => 'https://b.com/', remoteAddress: () => ({ ip: '10.1.2.3' }) });
    page.emit('response', { url: () => 'https://c.com/', remoteAddress: () => ({}) });
    expect(internal).toEqual([{ url: 'https://b.com/', ip: '10.1.2.3' }]);
  });
});
