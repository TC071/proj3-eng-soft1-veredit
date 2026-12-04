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
function positiveInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} deve ser um número inteiro positivo (valor atual: "${raw}").`);
  }
  return value;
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
  return url.toString().replace(/\/+$/, '');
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
  passwordResetTtlMinutes: positiveInt('PASSWORD_RESET_TTL_MINUTES', 30),
  db: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    database: process.env.POSTGRES_DB || 'veridit',
    user: process.env.POSTGRES_USER || 'veridit_user',
    password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
  }
};
