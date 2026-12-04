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

export const env = {
  port: parseInt(process.env.PORT || '8000', 10),
  nodeEnv,
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  evidenceStoragePath: process.env.EVIDENCE_STORAGE_PATH || './evidence_storage',
  db: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    database: process.env.POSTGRES_DB || 'veridit',
    user: process.env.POSTGRES_USER || 'veridit_user',
    password: process.env.POSTGRES_PASSWORD || 'veridit_secret',
  }
};
