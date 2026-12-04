import { createApp } from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { PostgresEmailOutbox } from './modules/identity/infra/email/PostgresEmailOutbox';
import { EmailOutboxWorker } from './modules/identity/infra/email/EmailOutboxWorker';
import { createEmailSender } from './modules/identity/infra/email/createEmailSender';

const app = createApp();

// C05 (ADR 8): envia em segundo plano os e-mails da caixa de saída
const emailWorker = new EmailOutboxWorker(new PostgresEmailOutbox(pool), createEmailSender(env.mail), {
  intervalMs: env.mail.workerIntervalMs,
});

const server = app.listen(env.port, () => {
  console.log(`===============================================`);
  console.log(`🚀 Veridit Backend iniciado com sucesso!`);
  console.log(`📡 Ouvindo na porta: ${env.port}`);
  console.log(`🛡️  Módulos carregados: Identidade (C02/C03/C05) & Registros (C10/C11/C12)`);
  console.log(`📧 E-mails: ${env.mail.smtpHost ? `SMTP ${env.mail.smtpHost}:${env.mail.smtpPort}` : 'terminal (desenvolvimento)'}`);
  console.log(`===============================================`);
  emailWorker.start();
});

// Encerramento ordenado (docker stop, Ctrl+C): para de aceitar requisições, espera o lote
// de e-mails em andamento terminar e fecha o banco
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} recebido: encerrando o backend...`);
  server.close();
  await emailWorker.stop();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
