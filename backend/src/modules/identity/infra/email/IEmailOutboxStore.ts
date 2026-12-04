/** Um e-mail pego da caixa de saída pelo worker. */
export interface OutboxEntry {
  id: string;
  recipient: string;
  template: string;
  payload: Record<string, unknown>;
  /** Tentativas feitas antes desta */
  attempts: number;
}

/**
 * Operações do worker sobre a caixa de saída (C05). Separadas de IEmailQueue, que é o
 * que os casos de uso enxergam (princípio I).
 */
export interface IEmailOutboxStore {
  /**
   * Pega até `limit` e-mails prontos para envio e os marca como SENDING. Também retoma
   * os SENDING presos há mais de `staleAfterMs` (worker que caiu no meio do envio).
   * Dois workers nunca pegam o mesmo e-mail.
   */
  claimBatch(limit: number, staleAfterMs: number): Promise<OutboxEntry[]>;
  /** Enviado: guarda o payload já sem os dados sensíveis. */
  markSent(id: string, attempts: number, payload: Record<string, unknown>): Promise<void>;
  /** Falhou, mas vai tentar de novo daqui a `retryInMs`. */
  markRetry(id: string, attempts: number, retryInMs: number, error: string): Promise<void>;
  /** Desistiu: guarda o payload já sem os dados sensíveis. */
  markFailed(id: string, attempts: number, payload: Record<string, unknown>, error: string): Promise<void>;
}
