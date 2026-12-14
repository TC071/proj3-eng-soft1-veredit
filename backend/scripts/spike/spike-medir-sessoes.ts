/**
 * Spike D01, pergunta 004: custo de 1, 3 e 5 sessões abertas navegando.
 * Abre as sessões direto pelo PuppeteerRemoteBrowserLauncher (no próprio processo, sem HTTP),
 * assina os quadros como o canal faria, rola a página e mede a árvore de processos deste Node
 * (Chromium + ffmpeg, se gravando): PSS e RSS em /proc, CPU por utime+stime.
 * PSS reparte a memória compartilhada entre os processos; RSS somado conta as bibliotecas várias vezes.
 * Uso: npx tsx scripts/spike/spike-medir-sessoes.ts [ns=1,3,5] [janelaSeg=20] [--gravar]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PublicNetworkUrlPolicy } from '../../src/modules/records/infra/PublicNetworkUrlPolicy';
import { PuppeteerRemoteBrowserLauncher } from '../../src/modules/records/infra/remote/PuppeteerRemoteBrowserLauncher';
import { PuppeteerRemoteBrowserSession } from '../../src/modules/records/infra/remote/PuppeteerRemoteBrowserSession';
import { OUTPUT_DIR, saveResult, sleep } from './spikeClient';
import { join } from 'node:path';
import { cpus, totalmem } from 'node:os';

const PAGE = 'https://pt.wikipedia.org/wiki/Brasil';
const TICKS = 100; // getconf CLK_TCK no Linux

function processTable(): Map<number, number> {
  const parent = new Map<number, number>();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      parent.set(Number(name), Number(fields[1]));
    } catch {
      /* processo saiu */
    }
  }
  return parent;
}

function descendants(root: number): number[] {
  const parent = processTable();
  const result: number[] = [];
  const queue = [root];
  while (queue.length) {
    const pid = queue.shift()!;
    for (const [child, ppid] of parent) if (ppid === pid) {
      result.push(child);
      queue.push(child);
    }
  }
  return result;
}

function memKb(pid: number): { pss: number; rss: number } {
  try {
    const text = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const get = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0);
    return { pss: get('Pss'), rss: get('Rss') };
  } catch {
    return { pss: 0, rss: 0 };
  }
}

function cpuTicks(pid: number): number {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return Number(fields[11]) + Number(fields[12]); // utime + stime
  } catch {
    return 0;
  }
}

function sample(pids: number[]) {
  let pss = 0, rss = 0, ticks = 0;
  for (const pid of pids) {
    const m = memKb(pid);
    pss += m.pss;
    rss += m.rss;
    ticks += cpuTicks(pid);
  }
  return { pss, rss, ticks };
}

async function run(n: number, windowSec: number, record: boolean) {
  const launcher = new PuppeteerRemoteBrowserLauncher(new PublicNetworkUrlPolicy());
  const sessions: PuppeteerRemoteBrowserSession[] = [];
  let frames = 0;
  let bytes = 0;
  const launchMs: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const s = await launcher.launch();
    launchMs.push(Math.round(performance.now() - t0));
    // Faz o que o canal faz com cada quadro: monta a mensagem binária
    s.onFrame((f) => {
      frames++;
      const header = Buffer.from(JSON.stringify({ w: f.cssWidth, h: f.cssHeight }));
      bytes += Buffer.concat([Buffer.alloc(4), header, f.jpeg]).length;
    });
    await s.dispatch({ type: 'navigate', url: PAGE });
    sessions.push(s);
  }
  await sleep(6000);
  if (record) for (const [i, s] of sessions.entries()) await s.startRecording(join(OUTPUT_DIR, `custo-${n}-${i}`));

  const idleTree = sample(descendants(process.pid));
  const nodeIdle = process.memoryUsage().rss;

  let running = true;
  const scrollers = sessions.map(async (s) => {
    let dir = 1;
    let i = 0;
    while (running) {
      if (++i % 15 === 0) dir = -dir;
      await s.dispatch({ type: 'wheel', x: 640, y: 400, deltaX: 0, deltaY: 200 * dir, modifiers: 0 }).catch(() => {});
      await sleep(300);
    }
  });
  const pids = descendants(process.pid);
  const start = sample(pids);
  const cpuNode0 = process.cpuUsage();
  const t0 = performance.now();
  frames = 0;
  bytes = 0;
  let peakPss = 0;
  while (performance.now() - t0 < windowSec * 1000) {
    await sleep(2000);
    peakPss = Math.max(peakPss, sample(descendants(process.pid)).pss);
  }
  const elapsed = (performance.now() - t0) / 1000;
  const end = sample(descendants(process.pid));
  const cpuNode = process.cpuUsage(cpuNode0);
  running = false;
  await Promise.all(scrollers);
  const nodeRss = process.memoryUsage().rss;
  if (record) for (const s of sessions) await s.stopRecording().catch(() => {});
  for (const s of sessions) await s.close('fim da medição');
  await sleep(1500);

  const filhosCpuPct = ((end.ticks - start.ticks) / TICKS / elapsed) * 100;
  const nodeCpuPct = ((cpuNode.user + cpuNode.system) / 1e6 / elapsed) * 100;
  return {
    sessoes: n,
    gravando: record,
    aberturaMs: launchMs,
    processosFilhos: pids.length,
    parado: { pssMiB: +(idleTree.pss / 1024).toFixed(0), rssSomadoMiB: +(idleTree.rss / 1024).toFixed(0) },
    navegando: {
      pssMiB: +(end.pss / 1024).toFixed(0),
      picoPssMiB: +(peakPss / 1024).toFixed(0),
      rssSomadoMiB: +(end.rss / 1024).toFixed(0),
      pssPorSessaoMiB: +(end.pss / 1024 / n).toFixed(0),
      cpuFilhosPctDeUmNucleo: +filhosCpuPct.toFixed(0),
      cpuNodePctDeUmNucleo: +nodeCpuPct.toFixed(0),
      cpuPorSessaoPctDeUmNucleo: +((filhosCpuPct + nodeCpuPct) / n).toFixed(0),
      quadrosPorSegundoTotal: +(frames / elapsed).toFixed(1),
      kbPorSegundoTotal: +(bytes / 1024 / elapsed).toFixed(0),
    },
    nodeRssMiB: { antes: +(nodeIdle / 1048576).toFixed(0), depois: +(nodeRss / 1048576).toFixed(0) },
  };
}

async function main() {
  const ns = (process.argv.find((a) => /^\d+(,\d+)*$/.test(a)) ?? '1,3,5').split(',').map(Number);
  const windowSec = Number(process.argv.find((a, i) => i > 2 && /^\d+$/.test(a) && a !== ns.join(',')) ?? 20);
  const record = process.argv.includes('--gravar');
  const results = [];
  for (const n of ns) {
    const r = await run(n, windowSec, record);
    console.log(JSON.stringify(r));
    results.push(r);
  }
  const out = { ambiente: process.env.SPIKE_AMBIENTE || 'WSL', maquina: { nucleos: cpus().length, memoriaMiB: Math.round(totalmem() / 1048576) }, janelaSeg: windowSec, resultados: results };
  console.log('salvo em', await saveResult(record ? 'custo-sessoes-gravando' : 'custo-sessoes', out));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
