import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const blankAsUnset = (env: NodeJS.ProcessEnv) =>
  Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    APP_URL: z.url().default('http://localhost:5173'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    LOG_LEVEL: z.string().default('info'),
    DATABASE_URL: z.string().optional(),
    DATA_DIR: z.string().optional(),
    LIVEKIT_URL: z.url(),
    LIVEKIT_API_URL: z.url().optional(),
    LIVEKIT_API_KEY: z.string(),
    LIVEKIT_API_SECRET: z.string(),
    MAX_PARTICIPANTS: z.coerce.number().int().min(2).default(100),
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    RECORDINGS_DIR: z.string().optional(),
    EGRESS_OUTPUT_DIR: z.string().default('/out'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: z.url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.NODE_ENV === 'production') {
      if (!env.DATABASE_URL) fail('DATABASE_URL', 'required in production');
      if (env.LIVEKIT_API_SECRET === 'local-development-secret-change-me') {
        fail('LIVEKIT_API_SECRET', 'is the public example value; anyone could enter your meetings with it');
      }
      const url = new URL(env.APP_URL);
      if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
        fail('APP_URL', 'must use https in production; browsers block the camera otherwise');
      }
    }
    if (env.SMTP_URL && !env.MAIL_FROM) fail('MAIL_FROM', 'required with SMTP_URL');
    if (env.S3_BUCKET && !(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)) {
      fail('S3_BUCKET', 'needs S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
    }
  });

export type StorageConfig =
  | { kind: 's3'; bucket: string; region: string; endpoint?: string; accessKeyId: string; secretAccessKey: string }
  | { kind: 'local'; dir: string; egressDir: string };

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(blankAsUnset(env));
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration (see .env.example):\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  let storage: StorageConfig | null = null;
  if (e.S3_BUCKET) {
    storage = {
      kind: 's3', bucket: e.S3_BUCKET, region: e.S3_REGION, endpoint: e.S3_ENDPOINT,
      accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY!,
    };
  } else if (e.RECORDINGS_DIR) {
    storage = { kind: 'local', dir: path.resolve(REPO_ROOT, e.RECORDINGS_DIR), egressDir: e.EGRESS_OUTPUT_DIR };
  }
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    appOrigin: new URL(e.APP_URL).origin,
    secureCookies: e.APP_URL.startsWith('https:'),
    trustProxy: e.TRUST_PROXY,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    /** Where the embedded development database lives when there is no DATABASE_URL. */
    dataDir: e.DATA_DIR,
    maxParticipants: e.MAX_PARTICIPANTS,
    mail: e.SMTP_URL ? { smtpUrl: e.SMTP_URL, from: e.MAIL_FROM! } : null,
    livekit: {
      /** Address browsers connect to. */
      url: e.LIVEKIT_URL,
      /** Address this server uses; differs inside Docker Compose. */
      apiUrl: e.LIVEKIT_API_URL ?? e.LIVEKIT_URL.replace(/^ws/, 'http'),
      apiKey: e.LIVEKIT_API_KEY,
      apiSecret: e.LIVEKIT_API_SECRET,
    },
    storage,
  };
}

export type Config = ReturnType<typeof loadConfig>;
