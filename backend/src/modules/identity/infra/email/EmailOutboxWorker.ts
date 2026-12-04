import { EmailMessage, RenderedEmail } from '../../domain/EmailMessage';
import { IEmailSender } from '../../domain/IEmailSender';
import { IEmailOutboxStore, OutboxEntry } from './IEmailOutboxStore';
import { renderEmail, stripSensitiveData, UnknownEmailTemplateError } from './templates';

export interface EmailOutboxWorkerOptions {
  /** Intervalo entre as leituras da caixa de saída */
  intervalMs: number;
  /** Quantos e-mails pegar de cada vez */
  batchSize?: number;
  /** Na última tentativa sem sucesso, o e-mail vira FAILED */
  maxAttempts?: number;
  /** Um SENDING mais antigo que isso é de um worker que caiu e volta para a fila */
  staleAfterMs?: number;
  /** Espera antes de cada nova tentativa: 1ª falha → [0], 2ª → [1]... (a última se repete) */
  retryDelaysMs?: number[];
}

export interface WorkerLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, err?: unknown): void;
}

const DEFAULTS = {
  batchSize: 10,
  maxAttempts: 5,
  staleAfterMs: 5 * 60_000,
  retryDelaysMs: [60_000, 2 * 60_000, 4 * 60_000, 8 * 60_000],
};

/** Tamanho máximo da mensagem de erro guardada em last_error */
const MAX_ERROR_LENGTH = 500;

/**
 * C05 (ADR 8): envia em segundo plano os e-mails da caixa de saída.
 *
 * A cada `intervalMs`, pega um lote (o store garante que dois workers não pegam o mesmo
 * e-mail), renderiza, entrega ao IEmailSender e registra o resultado. Se a entrega falha,
 * tenta de novo com espera crescente (1, 2, 4 e 8 min); na `maxAttempts`-ésima falha, desiste.
 * Depois do envio ou da desistência, os dados sensíveis (o link de redefinição) saem do histórico.
 *
 * Os logs trazem só o id e o template: nem o destinatário nem os dados do e-mail.
 */
export class EmailOutboxWorker {
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly staleAfterMs: number;
  private readonly retryDelaysMs: number[];

  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private currentTick: Promise<void> | null = null;

  constructor(
    private readonly store: IEmailOutboxStore,
    private readonly sender: IEmailSender,
    private readonly options: EmailOutboxWorkerOptions,
    private readonly logger: WorkerLogger = console
  ) {
    this.batchSize = options.batchSize ?? DEFAULTS.batchSize;
    this.maxAttempts = options.maxAttempts ?? DEFAULTS.maxAttempts;
    this.staleAfterMs = options.staleAfterMs ?? DEFAULTS.staleAfterMs;
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULTS.retryDelaysMs;
  }

  /** Começa a ler a caixa de saída (a primeira leitura é imediata). */
  public start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
  }

  /** Para de ler a caixa de saída e espera o lote em andamento terminar. */
  public async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.currentTick;
  }

  /** Processa um lote. Devolve quantos e-mails foram pegos. Público para os testes. */
  public async processBatch(): Promise<number> {
    const entries = await this.store.claimBatch(this.batchSize, this.staleAfterMs);
    for (const entry of entries) {
      await this.processEntry(entry);
    }
    return entries.length;
  }

  private schedule(delayMs: number): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.currentTick = this.tick().finally(() => {
        this.currentTick = null;
        if (this.running) this.schedule(this.options.intervalMs);
      });
    }, delayMs);
  }

  private async tick(): Promise<void> {
    try {
      // Lote cheio: provavelmente há mais e-mails esperando, então lê de novo sem esperar
      while (this.running && (await this.processBatch()) === this.batchSize) {
        // continua
      }
    } catch (err) {
      // Ex.: banco fora do ar. Os e-mails pegos ficam SENDING e voltam para a fila depois de staleAfterMs
      this.logger.error('Falha ao processar a caixa de saída de e-mails:', err);
    }
  }

  private async processEntry(entry: OutboxEntry): Promise<void> {
    const attempts = entry.attempts + 1;
    const label = `E-mail ${entry.id} (${entry.template})`;

    let rendered: RenderedEmail;
    try {
      rendered = renderEmail({ to: entry.recipient, template: entry.template, data: entry.payload } as EmailMessage);
    } catch (err) {
      // Erro de template não se resolve tentando de novo
      const message = describeError(err);
      await this.store.markFailed(entry.id, attempts, {}, message);
      this.logger.error(`${label}: não foi possível montar o e-mail, desistindo. ${message}`);
      if (!(err instanceof UnknownEmailTemplateError)) this.logger.error('Detalhes:', err);
      return;
    }

    try {
      await this.sender.send(rendered);
    } catch (err) {
      const message = describeError(err);
      if (attempts >= this.maxAttempts) {
        await this.store.markFailed(entry.id, attempts, stripSensitiveData(entry.template, entry.payload), message);
        this.logger.error(`${label}: falhou na tentativa ${attempts} de ${this.maxAttempts}, desistindo. ${message}`);
      } else {
        const retryInMs = this.retryDelayFor(attempts);
        await this.store.markRetry(entry.id, attempts, retryInMs, message);
        this.logger.warn(
          `${label}: falhou na tentativa ${attempts} de ${this.maxAttempts}; nova tentativa em ${Math.round(retryInMs / 1000)} s. ${message}`
        );
      }
      return;
    }

    await this.store.markSent(entry.id, attempts, stripSensitiveData(entry.template, entry.payload));
    this.logger.info(`${label}: enviado.`);
  }

  private retryDelayFor(attempts: number): number {
    return this.retryDelaysMs[Math.min(attempts - 1, this.retryDelaysMs.length - 1)];
  }
}

/**
 * Mensagem do erro para o log e para last_error. Falhas de conexão do Node às vezes chegam
 * como AggregateError sem mensagem (uma tentativa por IPv6 e outra por IPv4): nesse caso,
 * usa as mensagens internas. O código do erro (ex.: ECONNREFUSED) vai na frente.
 */
function describeError(err: unknown): string {
  let message: string;
  if (err instanceof Error) {
    message = err.message;
    if (!message && err instanceof AggregateError) {
      message = [...new Set(err.errors.map((inner) => (inner instanceof Error ? inner.message : String(inner))))].join('; ');
    }
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && !message.includes(code)) {
      message = message ? `${code}: ${message}` : code;
    }
  } else {
    message = String(err);
  }
  message = message || 'erro sem mensagem';
  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH)}…` : message;
}
