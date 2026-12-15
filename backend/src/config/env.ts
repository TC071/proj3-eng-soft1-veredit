import dotenv from 'dotenv';
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';

/**
 * Segredo usado só em desenvolvimento, quando JWT_SECRET não foi definido.
 * É público (está no código e no histórico do .env.example), por isso nunca é aceito
 * fora de NODE_ENV=development.
 */
const DEV_JWT_SECRET = 'super_secret_jwt_key_veridit_2026_change_in_production';

const TAMANHO_MINIMO_JWT_SECRET = 32;

/**
 * C-04: fora de NODE_ENV=development o backend não sobe sem um JWT_SECRET próprio.
 * Sem NODE_ENV definido, vale 'development' (execução local com `npm run dev`);
 * o Dockerfile e o docker-compose definem NODE_ENV=production.
 */
function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();

  if (nodeEnv === 'development') {
    if (!secret) {
      console.warn('⚠️  JWT_SECRET não definido: usando o segredo de desenvolvimento (NODE_ENV=development).');
      return DEV_JWT_SECRET;
    }
    return secret;
  }

  const gerar = 'Para gerar um valor: openssl rand -hex 32';
  if (!secret) {
    throw new Error(
      `JWT_SECRET não definido (NODE_ENV=${nodeEnv}). Fora do ambiente de desenvolvimento, ` +
        `defina JWT_SECRET no arquivo .env ou nas variáveis de ambiente. ${gerar}`
    );
  }
  if (secret === DEV_JWT_SECRET) {
    throw new Error(`JWT_SECRET usa o valor de exemplo publicado no repositório (NODE_ENV=${nodeEnv}). ${gerar}`);
  }
  if (secret.length < TAMANHO_MINIMO_JWT_SECRET) {
    throw new Error(
      `JWT_SECRET muito curto (${secret.length} caracteres; mínimo ${TAMANHO_MINIMO_JWT_SECRET}). ${gerar}`
    );
  }
  return secret;
}

/** Inteiro positivo de uma variável de ambiente, ou o padrão. Valor inválido impede a subida. */
function positiveInt(name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} deve ser um número inteiro positivo (valor atual: "${raw}").`);
  }
  if (value > max) {
    throw new Error(`${name} deve ser no máximo ${max} (valor atual: "${raw}").`);
  }
  return value;
}

/**
 * Quantos proxies reversos ficam na frente do backend (valor do "trust proxy" do Express).
 * Sem proxy (padrão), req.ip é o endereço da conexão e um X-Forwarded-For forjado é ignorado.
 * Atrás de um proxy, sem este ajuste, todos os clientes teriam o IP do proxy: o limite de
 * pedidos por IP da recuperação de senha (S7) viraria um limite global.
 * Nunca use "true" sem conhecer a topologia: qualquer cliente poderia escolher o próprio IP.
 */
function resolveTrustProxy(): number | false {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  if (!raw || raw === 'false' || raw === '0') return false;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops <= 0 || hops > 10) {
    throw new Error(
      `TRUST_PROXY deve ser o número de proxies reversos na frente do backend, de 1 a 10, ou vazio sem proxy (valor atual: "${raw}").`
    );
  }
  return hops;
}

/**
 * C05 (ADR 8): configuração do envio de e-mails.
 * Sem SMTP_HOST, só em NODE_ENV=development: os e-mails são escritos no terminal
 * (ConsoleEmailSender). Fora do desenvolvimento, o backend não sobe sem SMTP_HOST,
 * para que nenhum e-mail (como o de redefinição de senha) se perca em silêncio.
 */
function resolveMail() {
  const smtpHost = process.env.SMTP_HOST?.trim() || undefined;
  if (!smtpHost && nodeEnv !== 'development') {
    throw new Error(
      `SMTP_HOST não definido (NODE_ENV=${nodeEnv}). Fora do ambiente de desenvolvimento, ` +
        'configure o servidor de e-mail (SMTP_HOST, SMTP_PORT etc.). No docker compose, o padrão é o Mailpit.'
    );
  }
  return {
    smtpHost,
    smtpPort: positiveInt('SMTP_PORT', 1025),
    smtpSecure: process.env.SMTP_SECURE?.trim().toLowerCase() === 'true',
    smtpUser: process.env.SMTP_USER?.trim() || undefined,
    smtpPass: process.env.SMTP_PASS || undefined,
    from: process.env.MAIL_FROM?.trim() || 'Veridit <nao-responda@veridit.local>',
    workerIntervalMs: positiveInt('EMAIL_WORKER_INTERVAL_MS', 5000),
  };
}

/**
 * REQ 02 (S8): endereço do Portal Web, usado para montar o link de redefinição de senha.
 * O link nunca usa o cabeçalho Host da requisição, que um atacante controla.
 * Fora do desenvolvimento é obrigatório; em development, o padrão é o Vite local.
 */
function resolveFrontendUrl(): string {
  const raw = process.env.FRONTEND_URL?.trim();
  if (!raw) {
    if (nodeEnv === 'development') return 'http://localhost:3000';
    throw new Error(
      `FRONTEND_URL não definido (NODE_ENV=${nodeEnv}). Informe o endereço do Portal Web ` +
        '(ex.: https://veridit.exemplo.com.br), usado nos links de redefinição de senha.'
    );
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`FRONTEND_URL inválido: "${raw}". Use um endereço completo, como http://localhost:3000.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`FRONTEND_URL deve começar com http:// ou https:// (valor atual: "${raw}").`);
  }
  // O link é FRONTEND_URL + "/redefinir-senha?token=...": com "?", "#" ou usuário e senha no
  // endereço, ele sairia quebrado (ou exporia credenciais no e-mail)
  if (url.search || url.hash || url.username || url.password) {
    throw new Error(
      `FRONTEND_URL deve ser só o endereço do Portal Web, sem "?", "#" nem usuário e senha (valor atual: "${raw}").`
    );
  }
  return url.toString().replace(/\/+$/, '');
}

/** Liga/desliga lido de uma variável ("true"/"false", "1"/"0"); vazio, o padrão. Valor inválido impede a subida. */
function booleanFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`${name} deve ser "true" ou "false" (valor atual: "${raw}").`);
}

/** Texto de uma variável com tamanho máximo; vazio, o padrão. */
function boundedText(name: string, fallback: string, max: number): string {
  const value = process.env[name]?.trim() || fallback;
  if (value.length > max) {
    throw new Error(`${name} deve ter no máximo ${max} caracteres (valor atual tem ${value.length}).`);
  }
  return value;
}

/**
 * R4 (REQ 05 e 06): compra de créditos simulada com PIX estático (P3, P4).
 * - PIX_RECEIVER_KEY, PIX_RECEIVER_NAME (até 25) e PIX_RECEIVER_CITY (até 15): o recebedor do BR Code;
 * - PURCHASE_EXPIRATION_MINUTES: validade do PIX de uma compra;
 * - CREDITS_MANUAL_GRANT_ENABLED: concessão manual (P3). Sem valor, ligada fora de produção
 *   (development e testes) e desligada em NODE_ENV=production.
 */
function resolveCredits() {
  return {
    pixReceiverKey: boundedText('PIX_RECEIVER_KEY', 'gabrielmarcosgmms@outlook.com', 77),
    pixReceiverName: boundedText('PIX_RECEIVER_NAME', 'VERIDIT', 25),
    pixReceiverCity: boundedText('PIX_RECEIVER_CITY', 'SALVADOR', 15),
    purchaseExpirationMinutes: positiveInt('PURCHASE_EXPIRATION_MINUTES', 30, 24 * 60),
    manualGrantEnabled: booleanFlag('CREDITS_MANUAL_GRANT_ENABLED', nodeEnv !== 'production'),
  };
}

export const env = {
  port: parseInt(process.env.PORT || '8000', 10),
  nodeEnv,
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  evidenceStoragePath: process.env.EVIDENCE_STORAGE_PATH || './evidence_storage',
  mail: resolveMail(),
  frontendUrl: resolveFrontendUrl(),
  /** REQ 02 (S4): validade do link de redefinição de senha, em minutos */
  passwordResetTtlMinutes: positiveInt('PASSWORD_RESET_TTL_MINUTES', 30, 24 * 60),
  trustProxy: resolveTrustProxy(),
  /** LGPD (D56): por quantos dias guardar links de redefinição, IPs e e-mails já enviados */
  dataRetentionDays: positiveInt('DATA_RETENTION_DAYS', 30, 3650),
  /**
   * D117: navegador remoto (gravação de vídeo em alta integridade). Ligado por padrão em development
   * e no docker-compose (REMOTE_BROWSER_ENABLED=true); precisa do ffmpeg no servidor. Desligado, a
   * opção "alta integridade" do vídeo aparece desabilitada na tela, com a explicação.
   */
  remoteBrowser: {
    enabled: booleanFlag('REMOTE_BROWSER_ENABLED', nodeEnv === 'development'),
    /** Sessões simultâneas no total (cada usuário tem no máximo uma). Medido no spike: ~245 MiB cada. */
    maxSessions: positiveInt('REMOTE_BROWSER_MAX_SESSIONS', 3, 20),
    /** Tempo máximo de uma gravação, em segundos (D98: 2 min). */
    maxRecordingSeconds: positiveInt('REMOTE_BROWSER_MAX_RECORDING_SECONDS', 120, 600),
    /** Pasta dos arquivos temporários da gravação; vazio = pasta temporária do sistema. */
    workDir: process.env.REMOTE_BROWSER_WORK_DIR?.trim() || undefined,
    /** De quanto em quanto tempo o canal ao vivo confere de novo a sessão do Veridit (logout, troca de organização). */
    sessionCheckSeconds: positiveInt('REMOTE_BROWSER_SESSION_CHECK_SECONDS', 30, 600),
  },
  credits: resolveCredits(),
  db: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    database: process.env.POSTGRES_DB || 'veridit',
    user: process.env.POSTGRES_USER || 'veridit_user',
    password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
  }
};
