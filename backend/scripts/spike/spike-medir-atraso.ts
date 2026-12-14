/**
 * Spike D01, pergunta 001: atraso entre a ação e o quadro seguinte, pelo mesmo canal da tela.
 * Uso: npx tsx scripts/spike/spike-medir-atraso.ts [cliques=40] [rolagens=30]
 */
import { api, LATENCY_PAGE, login, saveResult, sleep, SpikeChannel, stats } from './spikeClient';

async function measure(channel: SpikeChannel, action: () => void, n: number, gapMs: number): Promise<number[]> {
  const samples: number[] = [];
  for (let i = 0; i < n; i++) {
    await sleep(gapMs);
    const t0 = performance.now();
    const next = channel.nextFrame(3000);
    action();
    const frame = await next;
    if (frame) samples.push(frame.atMs - t0);
  }
  return samples;
}

async function main() {
  const clicks = Number(process.argv[2] ?? 40);
  const wheels = Number(process.argv[3] ?? 30);
  const token = await login();
  await api.close(token);
  const t0 = performance.now();
  const opened = await api.open(token, LATENCY_PAGE);
  const openMs = performance.now() - t0;
  if (opened.status !== 201) throw new Error(`abrir sessão: ${opened.status} ${JSON.stringify(opened.data)}`);
  const channel = await SpikeChannel.connect(token);
  await sleep(1500);

  const click = () => {
    channel.send({ type: 'mouse', action: 'down', x: 200, y: 200, button: 'left', clickCount: 1 });
    channel.send({ type: 'mouse', action: 'up', x: 200, y: 200, button: 'left', clickCount: 1 });
  };
  const clickSamples = await measure(channel, click, clicks, 400);
  const wheelSamples = await measure(channel, () => channel.send({ type: 'wheel', x: 640, y: 400, deltaX: 0, deltaY: 200 }), wheels, 400);

  // Página real: rolagem na Wikipédia
  channel.send({ type: 'navigate', url: 'https://pt.wikipedia.org/wiki/Brasil' });
  await channel.waitNotice((n) => n.type === 'navigated' && n.url.includes('wikipedia'), 20000);
  await sleep(4000);
  const realWheel = await measure(channel, () => channel.send({ type: 'wheel', x: 640, y: 400, deltaX: 0, deltaY: 250 }), wheels, 500);

  channel.close();
  await api.close(token);
  const result = {
    ambiente: process.env.SPIKE_AMBIENTE || 'WSL',
    aberturaDaSessaoMs: Math.round(openMs),
    cliqueDataUrl: stats(clickSamples),
    rolagemDataUrl: stats(wheelSamples),
    rolagemWikipedia: stats(realWheel),
    amostras: { clickSamples, wheelSamples, realWheel },
  };
  console.log(JSON.stringify({ ...result, amostras: undefined }, null, 2));
  console.log('salvo em', await saveResult('atraso', result));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
