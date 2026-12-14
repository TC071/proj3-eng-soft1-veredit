/**
 * Spike D01, pergunta 002 (abordagem 002a): grava enquanto transmite, com um screencast só.
 * Compara quadros/s e atraso da transmissão antes e durante a gravação, e confere o WebM com ffprobe.
 * Uso: npx tsx scripts/spike/spike-gravar.ts [segundos=20]
 */
import { execFileSync } from 'node:child_process';
import { api, login, saveResult, sleep, SpikeChannel, stats } from './spikeClient';

async function scrollPhase(channel: SpikeChannel, seconds: number): Promise<{ latency: ReturnType<typeof stats>; fps: number; kbPerSecond: number }> {
  const start = performance.now();
  const samples: number[] = [];
  let dir = 1;
  let i = 0;
  while (performance.now() - start < seconds * 1000) {
    if (++i % 12 === 0) dir = -dir;
    const t0 = performance.now();
    const next = channel.nextFrame(2000);
    channel.send({ type: 'wheel', x: 640, y: 400, deltaX: 0, deltaY: 220 * dir });
    const frame = await next;
    if (frame) samples.push(frame.atMs - t0);
    await sleep(250);
  }
  const rate = channel.rate(start, performance.now());
  return { latency: stats(samples), fps: rate.fps, kbPerSecond: rate.kbPerSecond };
}

async function main() {
  const seconds = Number(process.argv[2] ?? 20);
  const token = await login();
  await api.close(token);
  const opened = await api.open(token, 'https://pt.wikipedia.org/wiki/Brasil');
  if (opened.status !== 201) throw new Error(`abrir sessão: ${opened.status}`);
  const channel = await SpikeChannel.connect(token);
  await sleep(4000);

  const before = await scrollPhase(channel, 10);

  const t0 = performance.now();
  const started = await api.startRecording(token);
  const startMs = performance.now() - t0;
  if (started.status !== 201) throw new Error(`gravar: ${started.status} ${JSON.stringify(started.data)}`);
  const during1 = await scrollPhase(channel, seconds / 2);
  channel.send({ type: 'navigate', url: 'https://pt.wikipedia.org/wiki/Salvador_(Bahia)' });
  await channel.waitNotice((n) => n.type === 'navigated' && n.url.includes('Salvador'), 20000);
  await sleep(2000);
  const during2 = await scrollPhase(channel, seconds / 2);

  const t1 = performance.now();
  const stopped = await api.stopRecording(token);
  const stopMs = performance.now() - t1;
  if (stopped.status !== 200) throw new Error(`parar: ${stopped.status} ${JSON.stringify(stopped.data)}`);

  // A transmissão continua depois de parar?
  const after = await scrollPhase(channel, 5);
  channel.close();
  await api.close(token);

  const probe = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'format=duration,size:stream=codec_name,width,height,nb_read_frames', '-of', 'json', stopped.data.filePath]).toString()
  );
  // Decodifica o arquivo inteiro: erro aqui = arquivo não tocável
  let decodeErrors = '';
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-i', stopped.data.filePath, '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (err: any) {
    decodeErrors = String(err.stderr ?? err.message).slice(0, 500);
  }

  const result = {
    ambiente: process.env.SPIKE_AMBIENTE || 'WSL',
    antesDeGravar: before,
    gravandoParte1: during1,
    gravandoParte2DepoisDeNavegar: during2,
    depoisDeParar: after,
    iniciarGravacaoMs: Math.round(startMs),
    pararGravacaoMs: Math.round(stopMs),
    gravacao: { ...stopped.data, visitedUrls: stopped.data.visitedUrls },
    ffprobe: probe,
    errosAoDecodificar: decodeErrors || null,
  };
  console.log(JSON.stringify(result, null, 2));
  console.log('salvo em', await saveResult('gravacao', result));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
