import { Router, type RequestHandler } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import { emailField, hashPassword, hashSecret, newPassword, newSecret, type Auth, type User } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { Mailer } from './email.js';
import { HttpError, parse } from './http.js';

type Purpose = 'verify' | 'reset';

/** Unused links one person can have at a time, so nobody can flood an inbox. */
const MAX_LINKS = 5;
const HOURS: Record<Purpose, number> = { verify: 24, reset: 1 };
const token = z.string({ error: 'This link is incomplete' }).min(1, 'This link is incomplete').max(200);

/** Email verification and password reset, both based on one-time links. */
export function createRecovery(db: Db, config: Config, mailer: Mailer | null, log: Logger) {
  async function sendLink(purpose: Purpose, user: Pick<User, 'id' | 'email'>) {
    if (!mailer) return;
    const [sent] = await db.query<{ count: number }>(
      'select count(*)::int as count from email_tokens where user_id = $1 and purpose = $2 and expires_at > now()', [user.id, purpose]);
    if (sent!.count >= MAX_LINKS) throw new HttpError(429, 'We’ve already sent you several emails. Check your inbox and spam folder.');
    const secret = newSecret();
    await db.query('delete from email_tokens where expires_at < now()');
    await db.query('insert into email_tokens (token_hash, user_id, purpose, expires_at) values ($1, $2, $3, $4)', [
      hashSecret(secret), user.id, purpose, new Date(Date.now() + HOURS[purpose] * 3_600_000),
    ]);
    // The part after # is never sent to servers, so the secret stays out of access logs.
    const link = `${config.appOrigin}/${purpose}#${secret}`;
    const [subject, body] = purpose === 'verify'
      ? ['Confirm your email for Confera', `Open this link to confirm your email address:\n\n${link}\n\nIt works for 24 hours. If you didn’t create a Confera account, ignore this email.`]
      : ['Reset your Confera password', `Open this link to choose a new password:\n\n${link}\n\nIt works once, for the next hour. If you didn’t ask for this, ignore this email; your password hasn’t changed.`];
    // Leaves out the name: whoever signs up chooses it, and could send strangers a message through us.
    await mailer.send(user.email, subject, `Hi,\n\n${body}\n`);
  }

  /** Deleting and reading in one statement means a link can't be used twice, even at the same moment. */
  async function redeem(purpose: Purpose, secret: string) {
    const [row] = await db.query<{ user_id: string }>(
      'delete from email_tokens where token_hash = $1 and purpose = $2 and expires_at > now() returning user_id',
      [hashSecret(secret), purpose],
    );
    if (!row) throw new HttpError(400, 'This link has expired or was already used. Request a new one.');
    return row.user_id;
  }

  const inBackground = (work: Promise<void>) => void work.catch((err) => log.error({ err }, 'could not send email'));
  const requireMailer = () => {
    if (!mailer) throw new HttpError(501, 'Email isn’t set up on this server');
  };

  function router(auth: Auth, limits: { attempt: RequestHandler; mail: RequestHandler }) {
    const routes = Router();

    routes.post('/forgot', limits.mail, async (req, res) => {
      requireMailer();
      const { email } = parse(z.object({ email: emailField }), req.body);
      const [user] = await db.query<User>('select id, email from users where email = $1', [email]);
      // Same answer either way, without waiting, so this can't be used to find out who has an account.
      if (user) inBackground(sendLink('reset', user));
      res.status(204).end();
    });

    routes.post('/reset', limits.attempt, async (req, res) => {
      const body = parse(z.object({ token, password: newPassword }), req.body);
      const userId = await redeem('reset', body.token);
      await db.query(
        'update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) where id = $1',
        [userId, await hashPassword(body.password)],
      );
      // Whoever knew the old password is signed out everywhere, and older reset links stop working.
      await db.query('delete from sessions where user_id = $1', [userId]);
      await db.query(`delete from email_tokens where user_id = $1 and purpose = 'reset'`, [userId]);
      await auth.startSession(res, userId);
      res.status(204).end();
    });

    routes.post('/verify', limits.attempt, async (req, res) => {
      const userId = await redeem('verify', parse(z.object({ token }), req.body).token);
      await db.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [userId]);
      res.status(204).end();
    });

    routes.post('/resend', limits.mail, async (req, res) => {
      requireMailer();
      const user = await auth.requireUser(req);
      if (!user.emailVerified) await sendLink('verify', user);
      res.status(204).end();
    });

    return routes;
  }

  return { router, welcome: (user: User) => inBackground(sendLink('verify', user)) };
}
