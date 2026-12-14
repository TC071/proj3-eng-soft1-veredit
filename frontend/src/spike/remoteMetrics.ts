/**
 * Spike D01 (pergunta 001): métricas da tela remota, puras e com relógio injetado.
 * Atraso = do envio de uma ação (clique, rolagem, tecla) até o próximo quadro recebido.
 */

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

export interface MetricsSnapshot {
  samples: number;
  medianMs: number | null;
  p95Ms: number | null;
  fps: number;
  kbPerSecond: number;
}

export class RemoteMetrics {
  private pendingSince: number | null = null;
  private pendingKind = '';
  readonly latencies: { kind: string; ms: number; atMs: number }[] = [];
  private frames: { atMs: number; bytes: number }[] = [];

  constructor(
    private readonly now: () => number = () => performance.now(),
    /** Ação sem quadro em resposta (a tela não mudou) é descartada depois disso. */
    private readonly maxWaitMs = 3000
  ) {}

  /** Uma ação foi enviada. Só a primeira de uma sequência conta, até chegar um quadro. */
  actionSent(kind: string): void {
    const t = this.now();
    if (this.pendingSince !== null && t - this.pendingSince <= this.maxWaitMs) return;
    this.pendingSince = t;
    this.pendingKind = kind;
  }

  frameReceived(bytes: number): number | null {
    const t = this.now();
    this.frames.push({ atMs: t, bytes });
    this.frames = this.frames.filter((f) => t - f.atMs <= 2000);
    if (this.pendingSince === null) return null;
    const ms = t - this.pendingSince;
    this.pendingSince = null;
    if (ms > this.maxWaitMs) return null;
    this.latencies.push({ kind: this.pendingKind, ms, atMs: t });
    return ms;
  }

  snapshot(): MetricsSnapshot {
    const t = this.now();
    const lastSecond = this.frames.filter((f) => t - f.atMs <= 1000);
    const values = this.latencies.map((l) => l.ms);
    return {
      samples: values.length,
      medianMs: percentile(values, 50),
      p95Ms: percentile(values, 95),
      fps: lastSecond.length,
      kbPerSecond: lastSecond.reduce((sum, f) => sum + f.bytes, 0) / 1024,
    };
  }
}
