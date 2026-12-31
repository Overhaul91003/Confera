import { scryptSync } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { env, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { t = await setup(); });

const readChat = (code: string, key: string) =>
  request(t.app).get(`/api/meetings/${code}/messages`).set('Authorization', `Bearer ${key}`);

describe('spare passes', () => {
  it.each(['removing someone', 'turning on approval'])('stop working after %s, but people in the call are unaffected', async (how) => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const hostPass = await t.join(host, code, 'Asha');
    const inCall = await t.join(t.guest(), code, 'Ben');
    const target = await t.join(t.guest(), code, 'Mallory');
    const spare = await t.join(t.guest(), code, 'Mallory again');
    t.present.clear();
    [hostPass, inCall].forEach((p) => t.present.add(p.identity));
    if (how === 'removing someone') await host.delete(`/api/meetings/${code}/participants/${target.identity}`).expect(204);
    else await host.put(`/api/meetings/${code}/approval`).send({ enabled: true }).expect(204);
    await readChat(code, spare.key).expect(401);
    await readChat(code, inCall.key).expect(200);
    await readChat(code, hostPass.key).expect(200);
  });
});

it('answers unusual characters with a normal error', async () => {
  const code = await t.createMeeting(await t.signedIn());
  await request(t.app).get('/api/meetings/%00').expect(400);
  await request(t.app).post(`/api/meetings/${code}/join`).send({ name: 'a\u0000b' }).expect(400);
});

it('upgrades older password hashes at sign-in', async () => {
  const account = { email: 'old@example.com', name: 'Old', password: 'correct horse battery' };
  await request(t.app).post('/api/auth/signup').send(account).expect(201);
  const salt = Buffer.alloc(16, 7);
  const old = `${salt.toString('hex')}:${scryptSync(account.password, salt, 64).toString('hex')}`;
  await t.db.query('update users set password_hash = $1 where email = $2', [old, account.email]);
  await request(t.app).post('/api/auth/login').send({ ...account, password: 'wrong password' }).expect(401);
  await request(t.app).post('/api/auth/login').send(account).expect(200);
  const [row] = await t.db.query<{ password_hash: string }>('select password_hash from users where email = $1', [account.email]);
  expect(row!.password_hash).not.toBe(old);
  await request(t.app).post('/api/auth/login').send(account).expect(200);
});

it('does not flood an inbox or put the chosen name in emails', async () => {
  t.emails.length = 0;
  await request(t.app).post('/api/auth/signup').send({ email: 'victim@example.com', name: 'Visit evil.example', password: 'correct horse battery' }).expect(201);
  for (let i = 0; i < 8; i++) await request(t.app).post('/api/auth/forgot').send({ email: 'victim@example.com' }).expect(204);
  await expect.poll(() => t.emails.filter((e) => e.subject.startsWith('Reset')).length).toBe(5);
  expect(t.emails.some((e) => e.text.includes('evil.example'))).toBe(false);
});

it('only trusts the exact folder background effects load from', async () => {
  const csp = (await request(t.app).get('/healthz')).headers['content-security-policy']!;
  expect(csp).not.toMatch(/cdn\.jsdelivr\.net(\/?[\s;]|$)/);
  expect(csp).not.toMatch(/storage\.googleapis\.com(\/?[\s;]|$)/);
});

it('refuses the public example secret in production', () => {
  const production = { ...env, NODE_ENV: 'production', DATABASE_URL: 'postgres://x', APP_URL: 'https://x.example' };
  expect(() => loadConfig(production)).not.toThrow();
  expect(() => loadConfig({ ...production, LIVEKIT_API_SECRET: 'local-development-secret-change-me' })).toThrow(/LIVEKIT_API_SECRET/);
});
