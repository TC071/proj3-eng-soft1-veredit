import { beforeEach, describe, expect, it } from 'vitest';
import { RenderedEmail } from '../../../src/modules/identity/domain/EmailMessage';
import { IEmailSender } from '../../../src/modules/identity/domain/IEmailSender';
import { EmailOutboxWorker, WorkerLogger } from '../../../src/modules/identity/infra/email/EmailOutboxWorker';
import { IEmailOutboxStore, OutboxEntry } from '../../../src/modules/identity/infra/email/IEmailOutboxStore';

type Status = 'PENDING' | 'SENDING' | 'SENT' | 'FAILED';
interface Row extends OutboxEntry {
  status: Status;
  retryInMs?: number;
  lastError?: string;
}

/** Caixa de saída em memória: cada claimBatch devolve os PENDING (ignora o horário da nova tentativa). */
class InMemoryOutbox implements IEmailOutboxStore {
  rows: Row[] = [];

  add(entry: Partial<Row> & Pick<Row, 'template' | 'payload'>): Row {
    const row: Row = { id: `id-${this.rows.length + 1}`, recipient: 'maria@exemplo.com.br', attempts: 0, status: 'PENDING', ...entry };
    this.rows.push(row);
    return row;
  }

  async claimBatch(limit: number): Promise<OutboxEntry[]> {
    const pending = this.rows.filter((row) => row.status === 'PENDING').slice(0, limit);
    pending.forEach((row) => (row.status = 'SENDING'));
    return pending.map(({ id, recipient, template, payload, attempts }) => ({
      id, recipient, template, payload: { ...payload }, attempts,
    }));
  }

  async markSent(id: string, attempts: number, payload: Record<string, unknown>): Promise<void> {
    Object.assign(this.find(id), { status: 'SENT', attempts, payload, lastError: undefined });
  }

  async markRetry(id: string, attempts: number, retryInMs: number, error: string): Promise<void> {
    Object.assign(this.find(id), { status: 'PENDING', attempts, retryInMs, lastError: error });
  }

  async markFailed(id: string, attempts: number, payload: Record<string, unknown>, error: string): Promise<void> {
    Object.assign(this.find(id), { status: 'FAILED', attempts, payload, lastError: error });
  }

  private find(id: string): Row {
    return this.rows.find((row) => row.id === id)!;
  }
}

/** Remetente falso: falha nas `failures` primeiras chamadas. */
class FakeSender implements IEmailSender {
  sent: RenderedEmail[] = [];
  constructor(private failures = 0) {}
  async send(email: RenderedEmail): Promise<void> {
    if (this.failures > 0) {
      this.failures--;
      throw new Error('connect ECONNREFUSED 127.0.0.1:1025');
    }
    this.sent.push(email);
  }
}

class SilentLogger implements WorkerLogger {
  lines: string[] = [];
  info(message: string) { this.lines.push(message); }
  warn(message: string) { this.lines.push(message); }
  error(message: string) { this.lines.push(message); }
}

const resetUrl = 'http://localhost:3000/redefinir-senha?token=segredo123';
const resetPayload = { name: 'Maria', resetUrl, expiresInMinutes: 30 };

describe('EmailOutboxWorker', () => {
  let outbox: InMemoryOutbox;
  let logger: SilentLogger;

  beforeEach(() => {
    outbox = new InMemoryOutbox();
    logger = new SilentLogger();
  });

  const worker = (sender: IEmailSender) =>
    new EmailOutboxWorker(outbox, sender, { intervalMs: 1000, maxAttempts: 5 }, logger);

  it('envia o e-mail, marca como SENT e apaga o link do histórico', async () => {
    const row = outbox.add({ template: 'passwordReset', payload: resetPayload });
    const sender = new FakeSender();

    await worker(sender).processBatch();

    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].to).toBe('maria@exemplo.com.br');
    expect(sender.sent[0].text).toContain(resetUrl);
    expect(row).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(row.payload).toEqual({ name: 'Maria', expiresInMinutes: 30 });
  });

  it('quando a entrega falha, agenda nova tentativa com espera crescente e depois envia', async () => {
    const row = outbox.add({ template: 'passwordReset', payload: resetPayload });
    const sender = new FakeSender(2);
    const w = worker(sender);

    await w.processBatch();
    expect(row).toMatchObject({ status: 'PENDING', attempts: 1, retryInMs: 60_000 });
    expect(row.lastError).toContain('ECONNREFUSED');
    expect(row.payload).toEqual(resetPayload); // ainda precisa do link para a próxima tentativa

    await w.processBatch();
    expect(row).toMatchObject({ status: 'PENDING', attempts: 2, retryInMs: 120_000 });

    await w.processBatch();
    expect(row).toMatchObject({ status: 'SENT', attempts: 3 });
    expect(sender.sent).toHaveLength(1);
  });

  it('desiste na 5ª falha, marca FAILED e apaga o link do histórico', async () => {
    const row = outbox.add({ template: 'passwordReset', payload: resetPayload });
    const w = worker(new FakeSender(Infinity));

    for (let i = 0; i < 5; i++) await w.processBatch();

    expect(row).toMatchObject({ status: 'FAILED', attempts: 5 });
    expect(row.payload).toEqual({ name: 'Maria', expiresInMinutes: 30 });
    expect(await w.processBatch()).toBe(0);
  });

  it('template desconhecido vira FAILED na hora, sem tentar enviar', async () => {
    const row = outbox.add({ template: 'naoExiste', payload: { qualquer: 'coisa' } });
    const sender = new FakeSender();

    await worker(sender).processBatch();

    expect(sender.sent).toHaveLength(0);
    expect(row).toMatchObject({ status: 'FAILED', attempts: 1, payload: {} });
  });

  it('não escreve o destinatário nem o link nos logs', async () => {
    outbox.add({ template: 'passwordReset', payload: resetPayload });
    outbox.add({ template: 'passwordReset', payload: resetPayload });
    const w = worker(new FakeSender(1));

    await w.processBatch();

    const logs = logger.lines.join('\n');
    expect(logs).not.toContain('segredo123');
    expect(logs).not.toContain('maria@exemplo.com.br');
    expect(logs).toContain('enviado');
  });

  it('start/stop: processa o que está na fila e para sem deixar timer ativo', async () => {
    outbox.add({ template: 'passwordChanged', payload: { name: 'Maria', changedAt: '2026-12-04T18:30:00.000Z' } });
    const sender = new FakeSender();
    const w = worker(sender);

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await w.stop();

    expect(sender.sent).toHaveLength(1);
    expect(outbox.rows[0].status).toBe('SENT');
  });
});

describe('mensagem de erro guardada', () => {
  it('usa as mensagens internas de um AggregateError sem mensagem', async () => {
    const outbox = new InMemoryOutbox();
    const row = outbox.add({ template: 'passwordChanged', payload: { name: 'Maria', changedAt: '2026-12-04T18:30:00.000Z' } });
    const erro = Object.assign(
      new AggregateError([new Error('connect ECONNREFUSED ::1:1025'), new Error('connect ECONNREFUSED 127.0.0.1:1025')]),
      { code: 'ECONNREFUSED' }
    );
    const sender: IEmailSender = { send: async () => { throw erro; } };

    await new EmailOutboxWorker(outbox, sender, { intervalMs: 1000 }, new SilentLogger()).processBatch();

    // O código já aparece nas mensagens internas, então não é repetido na frente
    expect(row.lastError).toBe('connect ECONNREFUSED ::1:1025; connect ECONNREFUSED 127.0.0.1:1025');
  });

  it('põe o código na frente quando a mensagem não o traz', async () => {
    const outbox = new InMemoryOutbox();
    const row = outbox.add({ template: 'passwordChanged', payload: { name: 'Maria', changedAt: '2026-12-04T18:30:00.000Z' } });
    const sender: IEmailSender = {
      send: async () => { throw Object.assign(new Error('Greeting never received'), { code: 'ETIMEDOUT' }); },
    };

    await new EmailOutboxWorker(outbox, sender, { intervalMs: 1000 }, new SilentLogger()).processBatch();

    expect(row.lastError).toBe('ETIMEDOUT: Greeting never received');
  });
});
