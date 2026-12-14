/**
 * Spike D01: teste de fumaça da tela /spike/navegador-remoto, com um Chromium "cliente" que abre
 * o frontend (Vite) como um usuário faria: abre a sessão, clica no canvas, digita, cola e lê o
 * painel de métricas. O atraso do painel vai do envio da ação ao recebimento do quadro (antes do desenho).
 * Uso: npx tsx scripts/spike/spike-fumaca-tela.ts [http://localhost:5174]
 */
import puppeteer from 'puppeteer';
import { api, LATENCY_PAGE, loginSession, saveResult, sleep } from './spikeClient';

const FRONT = process.argv[2] || 'http://localhost:5174';

const FORM_PAGE =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(`<!doctype html><html><body style="margin:0;font:18px sans-serif">
<input id="a" style="position:absolute;left:20px;top:20px;width:500px;height:30px">
<textarea id="b" style="position:absolute;left:20px;top:80px;width:500px;height:120px"></textarea>
<script>document.addEventListener('keydown',function(e){if(e.key==='F2'){e.preventDefault();
location.href='about:blank#'+encodeURIComponent(JSON.stringify({a:a.value,b:b.value}))}});</script></body></html>`);

async function main() {
  const session = await loginSession();
  const token: string = session.token;
  await api.close(token);
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--window-size=1400,1000'], defaultViewport: { width: 1400, height: 1000 } });
  try {
    const page = await browser.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await page.goto(FRONT + '/login', { waitUntil: 'networkidle0' });
    // Mesma sessão que a tela de login guardaria
    await page.evaluate((s) => {
      localStorage.setItem('@veridit:token', s.token);
      localStorage.setItem('@veridit:user', JSON.stringify(s.user));
      if (s.activeOrganization) localStorage.setItem('@veridit:activeOrganization', JSON.stringify(s.activeOrganization));
      if (s.organizations) localStorage.setItem('@veridit:organizations', JSON.stringify(s.organizations));
    }, session);
    await page.goto(FRONT + '/spike/navegador-remoto', { waitUntil: 'networkidle0' });

    const urlInput = await page.waitForSelector('input[aria-label="Endereço"]');
    await urlInput!.click({ clickCount: 3 });
    await page.evaluate((url) => {
      const input = document.querySelector('input[aria-label="Endereço"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, url);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, LATENCY_PAGE);
    const t0 = Date.now();
    await page.click('form button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Página remota:'), { timeout: 20000 });
    const openMs = Date.now() - t0;
    await sleep(1500);

    // Cliques no quadrado (página remota 100..400 x 100..300)
    const canvas = await page.$('canvas');
    const box = (await canvas!.boundingBox())!;
    const at = (x: number, y: number) => ({ x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height });
    for (let i = 0; i < 30; i++) {
      const p = at(250, 200);
      await page.mouse.click(p.x, p.y);
      await sleep(350);
    }
    for (let i = 0; i < 20; i++) {
      const p = at(640, 500);
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel({ deltaY: 200 });
      await sleep(350);
    }
    await sleep(800);
    const metricsText = await page.evaluate(() => document.body.innerText.match(/Atraso[^\n]*/)?.[0] ?? '');
    const fpsText = await page.evaluate(() => document.body.innerText.match(/Ida e volta[^\n]*/)?.[0] ?? '');

    // Teclado pela tela: formulário remoto
    await page.evaluate((url) => {
      const input = document.querySelector('input[aria-label="Endereço"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, url);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, FORM_PAGE);
    await page.click('form button[type=submit]');
    await sleep(1500);
    const pa = at(100, 35);
    await page.mouse.click(pa.x, pa.y);
    await sleep(200);
    // Caracteres fora do layout US chegam como "input" (sem keydown): caminho do onInput
    await page.keyboard.type('ç ã é ô à');
    await page.keyboard.down('Shift');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Shift');
    await page.keyboard.type('x');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await page.keyboard.type('linha1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('linha2 ');
    // Colar: evento paste com texto na área de transferência
    await page.evaluate(() => {
      const sink = document.querySelector('textarea[aria-label="Teclado do navegador remoto"]')!;
      const data = new DataTransfer();
      data.setData('text/plain', 'colado: ação, maçã');
      sink.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await sleep(300);
    await page.keyboard.press('F2');
    await page.waitForFunction(() => document.body.innerText.includes('about:blank#'), { timeout: 5000 }).catch(() => {});
    const remoteLine = await page.evaluate(() => document.body.innerText.match(/Página remota: ([^\n]*)/)?.[1] ?? '');
    const hash = remoteLine.includes('#') ? remoteLine.split('#')[1].split(' ')[0] : '';
    const values = hash ? JSON.parse(decodeURIComponent(hash)) : null;
    const expected = { a: 'ç ã é ô àA', b: 'linha1\nlinha2 colado: ação, maçã' };

    // Gravar e parar pela tela
    await page.click('button:not([disabled])::-p-text(Gravar)');
    await sleep(3000);
    await page.click('button::-p-text(Parar)');
    await page.waitForFunction(() => document.body.innerText.includes('Última gravação'), { timeout: 15000 });
    const recordingLine = await page.evaluate(() => document.body.innerText.match(/Última gravação[^\n]*/)?.[0] ?? '');

    await page.click('button::-p-text(Encerrar)');
    await sleep(800);
    const result = {
      aberturaPelaTelaMs: openMs,
      painelAtraso: metricsText,
      painelPing: fpsText,
      teclado: { obtido: values, esperado: expected, confere: JSON.stringify(values) === JSON.stringify(expected) },
      gravacao: recordingLine,
      errosNaPagina: pageErrors,
    };
    console.log(JSON.stringify(result, null, 2));
    console.log('salvo em', await saveResult('fumaca-tela', result));
  } finally {
    await browser.close();
    await api.close(token).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
