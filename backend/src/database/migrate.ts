import path from 'path';
import { runner } from 'node-pg-migrate';
import { env } from '../config/env';

/**
 * C-05: aplica as migrações de backend/migrations no banco configurado
 * (mesmas variáveis POSTGRES_* usadas pelo backend, lidas em config/env.ts).
 *
 * Uso:
 *   npm run migrate           aplica todas as migrações pendentes
 *   npm run migrate -- down   desfaz a última migração (só em desenvolvimento)
 *
 * As migrações já aplicadas ficam registradas na tabela public.pgmigrations.
 * Cada migração roda numa transação: se falhar, nada dela fica no banco.
 */
async function main(): Promise<void> {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';

  const applied = await runner({
    databaseUrl: {
      host: env.db.host,
      port: env.db.port,
      database: env.db.database,
      user: env.db.user,
      password: env.db.password,
    },
    // Resolvido a partir deste arquivo: funciona tanto em src/ (tsx) quanto em dist/ (node)
    dir: path.resolve(__dirname, '../../migrations'),
    migrationsTable: 'pgmigrations',
    direction,
    count: direction === 'up' ? Infinity : 1,
    checkOrder: true,
    verbose: false,
    log: (msg) => console.log(msg),
  });

  console.log(
    applied.length === 0
      ? `Banco "${env.db.database}" já está atualizado: nenhuma migração pendente.`
      : `Banco "${env.db.database}": ${applied.length} migração(ões) ${direction === 'up' ? 'aplicada(s)' : 'desfeita(s)'}: ${applied.map((m) => m.name).join(', ')}`
  );
}

main().catch((err) => {
  console.error('Falha ao executar as migrações:', err.message);
  process.exit(1);
});
