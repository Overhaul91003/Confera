import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { createAuth } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { Mailer } from './email.js';
import { HttpError, sameOriginOnly } from './http.js';
import type { LivekitGateway } from './livekit.js';
import { meetingRouter } from './meetings.js';
import { createRecordings } from './recordings.js';
import { createRecovery } from './recovery.js';
import { webhookRouter } from './webhooks.js';

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

function securityHeaders(config: Config) {
  const livekit = new URL(config.livekit.url);
  const http = livekit.protocol.replace('ws', 'http');
  const connect = [`${livekit.protocol}//${livekit.host}`, `${http}//${livekit.host}`];
  if (livekit.hostname.endsWith('.livekit.cloud')) connect.push('wss://*.livekit.cloud', 'https://*.livekit.cloud');
  // Background effects load from these two folders. Allowing the whole host would let any public package run here.
  // Keep the version in step with @mediapipe/tasks-vision; the end-to-end test fails if they differ.
  const effectsCode = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm/';
  const effectsModel = 'https://storage.googleapis.com/mediapipe-models/';
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'", effectsCode],
        workerSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", ...connect, effectsCode, effectsModel],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        fontSrc: ["'self'"],
        upgradeInsecureRequests: config.secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: config.secureCookies,
  });
}

export function createApp({ config, db, livekit, mailer, log }: {
  config: Config; db: Db; livekit: LivekitGateway; mailer: Mailer | null; log: Logger;
}) {
  const limit = (windowSeconds: number, max: number) =>
    rateLimit({
      windowMs: windowSeconds * 1000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
      skip: () => config.env === 'test',
      handler: () => {
        throw new HttpError(429, 'Too many attempts. Wait a moment and try again.');
      },
    });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders(config));
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
    next();
  });

  app.get('/healthz', async (_req, res) => {
    await db.query('select 1');
    res.json({ status: 'ok' });
  });

  app.use('/api', pinoHttp({
    logger: log,
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  }));

  const recordings = createRecordings(db, livekit, log);
  app.use('/api/livekit/webhook', webhookRouter(db, livekit, recordings));

  const recovery = createRecovery(db, config, mailer, log);
  const attempts = limit(15 * 60, 30);
  const auth = createAuth(db, config, attempts, recovery.welcome);
  app.use('/api', sameOriginOnly(config.appOrigin), express.json({ limit: '32kb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/config', (_req, res) => {
    res.json({ recording: config.storage !== null, email: mailer !== null });
  });
  app.use('/api/auth', auth.router, recovery.router(auth, { attempt: attempts, mail: limit(60 * 60, 10) }));
  app.use('/api/meetings', meetingRouter({
    db, config, auth, livekit, recordings, log, limits: { join: limit(60, 600), chat: limit(10, 40), create: limit(60 * 60, 60) },
  }));
  app.use('/api', () => {
    throw new HttpError(404, 'Not found');
  });

  if (existsSync(WEB_DIST)) {
    app.use('/assets', express.static(`${WEB_DIST}/assets`, { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(WEB_DIST));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: WEB_DIST }));
  }

  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    // PostgreSQL can't store some characters, such as the null character (22021).
    const status = error instanceof HttpError ? error.status : error?.code === '22021' ? 400 : Number(error?.status) || 500;
    if (status >= 500 && !(error instanceof HttpError)) log.error({ err: error }, 'request failed');
    const message = error instanceof HttpError ? error.message
      : status < 500 ? 'Invalid request' : 'Something went wrong on our side. Try again.';
    res.status(status).json({ error: message });
  };
  app.use(onError);
  return app;
}
