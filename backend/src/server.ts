import { buildApplication } from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { PostgresEmailOutbox } from './modules/identity/infra/email/PostgresEmailOutbox';
import { EmailOutboxWorker } from './modules/identity/infra/email/EmailOutboxWorker';
import { createEmailSender } from './modules/identity/infra/email/createEmailSender';
import { PostgresIdentityDataRetention } from './modules/identity/infra/PostgresIdentityDataRetention';
import { PostgresPurchaseRepository } from './modules/credits/infra/PostgresPurchaseRepository';
import { ExpirePurchasesUseCase } from './modules/credits/usecases/ExpirePurchasesUseCase';

const { app, remoteBrowser } = buildApplication();

// C05 (ADR 8): envia em segundo plano os e-mails da caixa de saída
const emailWorker = new EmailOutboxWorker(new PostgresEmailOutbox(pool), createEmailSender(env.mail), {
  intervalMs: env.mail.workerIntervalMs,
});

// LGPD (D56): apaga os dados pessoais antigos ao iniciar e depois a cada hora
const RETENTION_INTERVAL_MS = 60 * 60_000;
const dataRetention = new PostgresIdentityDataRetention(pool);
// R4 (P4, P5): no mesmo timer, expira as compras pendentes vencidas e apaga telefone e endereço
// das canceladas ou expiradas antigas
const expirePurchases = new ExpirePurchasesUseCase(new PostgresPurchaseRepository(pool), {
  retentionDays: env.dataRetentionDays,
});
async function purgeOldData(): Promise<void> {
  try {
    const removed = await dataRetention.purge(env.dataRetentionDays);
    const total = Object.values(removed).reduce((sum, count) => sum + count, 0);
    if (total > 0) console.log(`Retenção de dados (${env.dataRetentionDays} dias): removidos ${JSON.stringify(removed)}`);
  } catch (err: any) {
    console.error('Erro na limpeza dos dados antigos:', err?.message ?? err);
  }
  try {
    const { expired, billingPurged } = await expirePurchases.execute();
    if (expired + billingPurged > 0) {
      console.log(`Compras: ${expired} expirada(s); faturamento apagado de ${billingPurged} (P5).`);
    }
  } catch (err: any) {
    console.error('Erro ao expirar compras:', err?.message ?? err);
  }
}
let retentionTimer: NodeJS.Timeout | null = null;
let currentPurge: Promise<void> | null = null;
function schedulePurge(): void {
  if (currentPurge) return; // a anterior ainda está rodando
  currentPurge = purgeOldData().finally(() => {
    currentPurge = null;
  });
}

// D117: navegador remoto (gravação em alta integridade), com REMOTE_BROWSER_ENABLED
let remoteExpireTimer: NodeJS.Timeout | null = null;

const server = app.listen(env.port, () => {
  console.log(`===============================================`);
  console.log(`🚀 Veridit Backend iniciado com sucesso!`);
  console.log(`📡 Ouvindo na porta: ${env.port}`);
  console.log(`🛡️  Módulos carregados: Identidade (C02/C03/C05) & Registros (C10/C11/C12)`);
  console.log(`📧 E-mails: ${env.mail.smtpHost ? `SMTP ${env.mail.smtpHost}:${env.mail.smtpPort}` : 'terminal (desenvolvimento)'}`);
  console.log(`===============================================`);
  emailWorker.start();
  schedulePurge();
  retentionTimer = setInterval(schedulePurge, RETENTION_INTERVAL_MS);
  if (remoteBrowser) {
    console.log(`🌐 Navegador remoto ligado (máx. ${env.remoteBrowser.maxSessions} sessões, gravação de até ${env.remoteBrowser.maxRecordingSeconds} s)`);
    // Conclui gravações que passaram do tempo máximo e destrói sessões vencidas
    remoteExpireTimer = setInterval(() => {
      remoteBrowser.expireSessions
        .execute()
        .catch((err: any) => console.error('[remote] erro na manutenção das sessões:', err?.message ?? err));
    }, 5_000);
  }
});
remoteBrowser?.gateway.attach(server);

// Encerramento ordenado (docker stop, Ctrl+C): para de aceitar requisições, espera o lote
// de e-mails em andamento terminar e fecha o banco
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} recebido: encerrando o backend...`);
  server.close();
  if (retentionTimer) clearInterval(retentionTimer);
  if (remoteExpireTimer) clearInterval(remoteExpireTimer);
  if (remoteBrowser) {
    remoteBrowser.gateway.close();
    await remoteBrowser.closeAll();
  }
  await emailWorker.stop();
  await currentPurge; // espera a limpeza em andamento antes de fechar o banco
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
