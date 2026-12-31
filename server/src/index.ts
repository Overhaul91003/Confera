import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createMailer } from './email.js';
import { createLivekit } from './livekit.js';

const config = loadConfig(process.env);
const log = pino({ level: config.logLevel });
const db = await openDb({
  url: config.databaseUrl,
  dataDir: config.dataDir ?? fileURLToPath(new URL('../../.data/db', import.meta.url)),
  onError: (err) => log.error({ err }, 'database connection error'),
});
const app = createApp({ config, db, livekit: createLivekit(config), mailer: createMailer(config), log });

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  log.info(`Confera API listening on port ${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    log.info('shutting down');
    server.close(() => void db.close().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
