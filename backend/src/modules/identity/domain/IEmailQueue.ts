import { EmailMessage } from './EmailMessage';

/**
 * C05 (ADR 8): fila de e-mails, vista por quem pede o envio.
 *
 * `enqueue` só registra o pedido e retorna: o envio acontece depois, em segundo plano,
 * com novas tentativas se o provedor falhar. Assim, uma lentidão do provedor nunca atrasa
 * quem pediu o e-mail.
 *
 * Princípios:
 * - D (Dependency Inversion): os casos de uso dependem desta interface, não da tabela
 *   identidade.email_outbox. Quando a fila Redis + BullMQ (C18, R1) chegar, troca-se só
 *   a implementação.
 * - I (Interface Segregation): quem enfileira não vê as operações do worker.
 */
export interface IEmailQueue {
  enqueue(message: EmailMessage): Promise<void>;
}
