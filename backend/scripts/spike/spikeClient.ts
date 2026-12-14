/**
 * Spike D01: cliente de linha de comando do navegador remoto, usado pelos scripts de medição.
 * Fala com o backend do spike pela mesma API REST + WebSocket da tela /spike/navegador-remoto.
 * Usuário de teste: criado na primeira execução, com senha aleatória guardada em
 * spike-output/.spike-user.json (fora do git). Nada digitado vai para log.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import WebSocket from 'ws';

export const API = process.env.SPIKE_API_URL || 'http://localhost:8100/api';
export const OUTPUT_DIR = join(__dirname, '..', '..', 'spike-output');

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function http(method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; data: any }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}

/** CPF válido aleatório (dígitos verificadores corretos), só para o usuário de teste. */
function randomCpf(): string {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((acc, n, i) => acc + n * (len + 1 - i), 0);
    const r = (sum * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join('');
}

export async function login(suffix = ''): Promise<string> {
  return (await loginSession(suffix)).token;
}

/** Resposta completa do login (token, usuário, organizações), para montar a sessão da tela. */
export async function loginSession(suffix = ''): Promise<any> {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const file = join(OUTPUT_DIR, `.spike-user${suffix}.json`);
  let user: { email: string; password: string };
  try {
    user = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    user = { email: `spike.remoto${suffix}.${Date.now()}@veridit.local`, password: randomBytes(18).toString('base64url') };
    const reg = await http('POST', '/identity/register', { name: `Spike navegador remoto${suffix}`, email: user.email, password: user.password, accountType: 'common', cpf: randomCpf() });
    if (reg.status >= 300) throw new Error(`cadastro do usuário de teste falhou: ${reg.status} ${JSON.stringify(reg.data)}`);
    await writeFile(file, JSON.stringify(user));
  }
  const res = await http('POST', '/identity/login', user);
  if (res.status !== 200 || !res.data.token) throw new Error(`login falhou: ${res.status}`);
  return res.data;
}

export const api = {
  open: (token: string, url?: string) => http('POST', '/remote-sessions', url ? { url } : {}, token),
  close: (token: string) => http('DELETE', '/remote-sessions', undefined, token),
  startRecording: (token: string) => http('POST', '/remote-sessions/recording', undefined, token),
  stopRecording: (token: string) => http('DELETE', '/remote-sessions/recording', undefined, token),
};

export interface FrameInfo {
  seq: number;
  w: number;
  h: number;
  bytes: number;
  atMs: number;
}

/** Canal WebSocket com contadores de quadros e a espera do "próximo quadro". */
export class SpikeChannel {
  readonly frames: FrameInfo[] = [];
  readonly notices: any[] = [];
  private waiters: Array<(f: FrameInfo) => void> = [];
  private noticeWaiters: Array<{ match: (n: any) => boolean; resolve: (n: any) => void }> = [];
  private constructor(private readonly ws: WebSocket) {}

  static async connect(token: string): Promise<SpikeChannel> {
    const ws = new WebSocket(`${API.replace(/^http/, 'ws')}/remote-sessions/ws`);
    const channel = new SpikeChannel(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
      ws.once('error', reject);
      ws.once('close', (code, reason) => reject(new Error(`canal fechado ${code} ${reason}`)));
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          const buf = data as Buffer;
          const headerLength = buf.readUInt32BE(0);
          const header = JSON.parse(buf.subarray(4, 4 + headerLength).toString());
          const info = { seq: header.seq, w: header.w, h: header.h, bytes: buf.length, atMs: performance.now() };
          channel.frames.push(info);
          const waiters = channel.waiters;
          channel.waiters = [];
          waiters.forEach((w) => w(info));
          return;
        }
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ready') resolve();
        if (msg.type === 'notice') {
          channel.notices.push(msg.notice);
          channel.noticeWaiters = channel.noticeWaiters.filter((w) => {
            if (!w.match(msg.notice)) return true;
            w.resolve(msg.notice);
            return false;
          });
        }
      });
    });
    return channel;
  }

  send(message: object): void {
    this.ws.send(JSON.stringify(message));
  }

  nextFrame(timeoutMs = 3000): Promise<FrameInfo | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== done);
        resolve(null);
      }, timeoutMs);
      const done = (f: FrameInfo) => {
        clearTimeout(timer);
        resolve(f);
      };
      this.waiters.push(done);
    });
  }

  waitNotice(match: (n: any) => boolean, timeoutMs = 15000): Promise<any | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      this.noticeWaiters.push({ match, resolve: (n) => (clearTimeout(timer), resolve(n)) });
    });
  }

  /** Quadros por segundo e KB/s numa janela [fromMs, toMs] (performance.now). */
  rate(fromMs: number, toMs: number): { fps: number; kbPerSecond: number; frames: number } {
    const inWindow = this.frames.filter((f) => f.atMs >= fromMs && f.atMs <= toMs);
    const seconds = (toMs - fromMs) / 1000;
    return {
      frames: inWindow.length,
      fps: +(inWindow.length / seconds).toFixed(1),
      kbPerSecond: +(inWindow.reduce((s, f) => s + f.bytes, 0) / 1024 / seconds).toFixed(0),
    };
  }

  close(): void {
    this.ws.close();
  }
}

export function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
  return {
    n: sorted.length,
    min: +sorted[0]?.toFixed(1),
    median: +at(50)?.toFixed(1),
    p95: +at(95)?.toFixed(1),
    max: +sorted[sorted.length - 1]?.toFixed(1),
  };
}

export async function saveResult(name: string, data: unknown): Promise<string> {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const file = join(OUTPUT_DIR, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(data, null, 2));
  return file;
}

/** Página data: para clique (troca a cor do quadrado) e rolagem (página alta). */
export const LATENCY_PAGE =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(`<!doctype html><html><body style="margin:0;font:16px sans-serif">
<div id="alvo" style="position:absolute;left:100px;top:100px;width:300px;height:200px;background:#c00"
 onmousedown="this.style.background=this.style.background==='rgb(204, 0, 0)'?'#00c':'#c00';this.textContent=Date.now()"></div>
<div style="height:20000px;background:linear-gradient(#fff,#000)"></div></body></html>`);
