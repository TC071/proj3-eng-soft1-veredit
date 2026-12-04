import { Pool } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import { EmailMessage } from '../../domain/EmailMessage';
import { IEmailQueue } from '../../domain/IEmailQueue';
import { IEmailOutboxStore, OutboxEntry } from './IEmailOutboxStore';

/**
 * C05 (ADR 8): caixa de saída de e-mails na tabela identidade.email_outbox.
 *
 * Faz o papel da fila enquanto o Redis + BullMQ (C18) não existe: `enqueue` só grava
 * o pedido; o EmailOutboxWorker envia depois. A tabela também é o histórico dos envios.
 */
export class PostgresEmailOutbox implements IEmailQueue, IEmailOutboxStore {
  constructor(private readonly pool: Pool) {}

  public async enqueue(message: EmailMessage): Promise<void> {
    await this.pool.query(
      `INSERT INTO identidade.email_outbox (id, recipient, template, payload)
       VALUES ($1, $2, $3, $4)`,
      [uuidv4(), message.to, message.template, JSON.stringify(message.data)]
    );
  }

  public async claimBatch(limit: number, staleAfterMs: number): Promise<OutboxEntry[]> {
    // FOR UPDATE SKIP LOCKED: dois workers (ou réplicas) nunca pegam o mesmo e-mail
    const res = await this.pool.query(
      `UPDATE identidade.email_outbox
          SET status = 'SENDING', locked_at = now(), updated_at = now()
        WHERE id IN (
              SELECT id
                FROM identidade.email_outbox
               WHERE (status = 'PENDING' AND next_attempt_at <= now())
                  OR (status = 'SENDING' AND locked_at < now() - make_interval(secs => $2::double precision / 1000))
               ORDER BY next_attempt_at
               LIMIT $1
               FOR UPDATE SKIP LOCKED)
       RETURNING id, recipient, template, payload, attempts`,
      [limit, staleAfterMs]
    );
    return res.rows.map((row) => ({
      id: row.id,
      recipient: row.recipient,
      template: row.template,
      payload: row.payload ?? {},
      attempts: row.attempts,
    }));
  }

  public async markSent(id: string, attempts: number, payload: Record<string, unknown>): Promise<void> {
    await this.pool.query(
      `UPDATE identidade.email_outbox
          SET status = 'SENT', attempts = $2, payload = $3, sent_at = now(),
              locked_at = NULL, last_error = NULL, updated_at = now()
        WHERE id = $1`,
      [id, attempts, JSON.stringify(payload)]
    );
  }

  public async markRetry(id: string, attempts: number, retryInMs: number, error: string): Promise<void> {
    await this.pool.query(
      `UPDATE identidade.email_outbox
          SET status = 'PENDING', attempts = $2,
              next_attempt_at = now() + make_interval(secs => $3::double precision / 1000),
              locked_at = NULL, last_error = $4, updated_at = now()
        WHERE id = $1`,
      [id, attempts, retryInMs, error]
    );
  }

  public async markFailed(
    id: string,
    attempts: number,
    payload: Record<string, unknown>,
    error: string
  ): Promise<void> {
    await this.pool.query(
      `UPDATE identidade.email_outbox
          SET status = 'FAILED', attempts = $2, payload = $3,
              locked_at = NULL, last_error = $4, updated_at = now()
        WHERE id = $1`,
      [id, attempts, JSON.stringify(payload), error]
    );
  }
}
