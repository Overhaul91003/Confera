import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { promisify } from 'node:util';
import { parseCookie as parseCookies } from 'cookie';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError, parse } from './http.js';

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

const COOKIE = 'confera_session';
const SESSION_DAYS = 14;
const derive = promisify<string, Buffer, number, ScryptOptions, Buffer>(scrypt);
/** OWASP's recommended strength for 16 MB of memory per hash. */
const PASSES = 5;

export const newSecret = () => randomBytes(32).toString('base64url');
/** Secrets are 256-bit random values, so a plain SHA-256 is enough to store them safely. */
export const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64, { p: PASSES })).toString('hex')}:${PASSES}`;
}

async function verifyPassword(password: string, stored: string) {
  const [salt = '', hash = '', passes = '1'] = stored.split(':');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64, { p: Number(passes) }), Buffer.from(hash, 'hex'));
}

export const emailField = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));
export const newPassword = z.string({ error: 'Enter a password' }).min(10, 'Use at least 10 characters').max(200, 'Password is too long');
const signupBody = z.object({
  email: emailField,
  name: z.string({ error: 'Enter your name' }).trim().min(1, 'Enter your name').max(60, 'Name is too long'),
  password: newPassword,
});
const loginBody = z.object({ email: emailField, password: z.string({ error: 'Enter your password' }).max(200) });

export function createAuth(db: Db, config: Config, limiter: RequestHandler, onSignup: (user: User) => void) {
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, path: '/' } as const;
  // Compared against when the email is unknown, so response time doesn't reveal who has an account.
  const decoyHash = hashPassword(newSecret());

  async function currentUser(req: Request): Promise<User | null> {
    const token = parseCookies(req.headers.cookie ?? '')[COOKIE];
    if (!token) return null;
    const [user] = await db.query<User>(
      `select u.id, u.email, u.name, u.email_verified_at is not null as "emailVerified" from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [hashSecret(token)],
    );
    return user ?? null;
  }

  async function requireUser(req: Request): Promise<User> {
    const user = await currentUser(req);
    if (!user) throw new HttpError(401, 'Sign in to continue');
    return user;
  }

  async function startSession(res: Response, userId: string) {
    const token = newSecret();
    const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
    await db.query('delete from sessions where expires_at < now()');
    await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [
      hashSecret(token), userId, expires,
    ]);
    res.cookie(COOKIE, token, { ...cookieOptions, expires });
  }

  const router = Router();

  router.post('/signup', limiter, async (req, res) => {
    const body = parse(signupBody, req.body);
    const [user] = await db.query<User>(
      `insert into users (id, email, name, password_hash) values ($1, $2, $3, $4)
       on conflict (email) do nothing returning id, email, name, false as "emailVerified"`,
      [randomUUID(), body.email, body.name, await hashPassword(body.password)],
    );
    if (!user) throw new HttpError(409, 'An account with this email already exists');
    onSignup(user);
    await startSession(res, user.id);
    res.status(201).json({ user });
  });

  router.post('/login', limiter, async (req, res) => {
    const body = parse(loginBody, req.body);
    const [row] = await db.query<User & { password_hash: string }>(
      'select id, email, name, password_hash, email_verified_at is not null as "emailVerified" from users where email = $1', [body.email]);
    const valid = await verifyPassword(body.password, row?.password_hash ?? (await decoyHash));
    if (!row || !valid) throw new HttpError(401, 'Email or password is incorrect');
    // Accounts from before hashes were strengthened are upgraded the next time they sign in.
    if (!row.password_hash.endsWith(`:${PASSES}`)) {
      await db.query('update users set password_hash = $2 where id = $1', [row.id, await hashPassword(body.password)]);
    }
    await startSession(res, row.id);
    res.json({ user: { id: row.id, email: row.email, name: row.name, emailVerified: row.emailVerified } });
  });

  router.post('/logout', async (req, res) => {
    const token = parseCookies(req.headers.cookie ?? '')[COOKIE];
    if (token) await db.query('delete from sessions where token_hash = $1', [hashSecret(token)]);
    res.clearCookie(COOKIE, cookieOptions).status(204).end();
  });

  router.get('/me', async (req, res) => {
    res.json({ user: await currentUser(req) });
  });

  return { router, currentUser, requireUser, startSession };
}

export type Auth = ReturnType<typeof createAuth>;
