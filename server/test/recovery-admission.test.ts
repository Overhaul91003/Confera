import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createMailer } from '../src/email.js';
import { env, setup } from './helpers.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { t = await setup(); });

const linkIn = (text: string) => /\/(?:verify|reset)#(\S+)/.exec(text)![1]!;

describe('email links', () => {
  const account = { email: 'dev@example.com', name: 'Dev', password: 'the first password' };
  const post = (path: string, body: object) => request(t.app).post(`/api/auth/${path}`).send(body);

  it('confirms an email address once', async () => {
    const agent = t.guest();
    expect((await agent.post('/api/auth/signup').send(account).expect(201)).body.user.emailVerified).toBe(false);
    await expect.poll(() => t.emails.length).toBe(1);
    const token = linkIn(t.emails[0]!.text);
    await post('reset', { token, password: 'sneaky new password' }).expect(400);
    await post('verify', { token }).expect(204);
    await post('verify', { token }).expect(400);
    expect((await agent.get('/api/auth/me')).body.user.emailVerified).toBe(true);
  });

  it('resets a password, signs out other devices, and works once', async () => {
    const oldDevice = t.guest();
    await oldDevice.post('/api/auth/login').send(account).expect(200);
    t.emails.length = 0;
    await post('forgot', { email: account.email }).expect(204);
    await expect.poll(() => t.emails.length).toBe(1);
    const token = linkIn(t.emails[0]!.text);
    await post('reset', { token, password: 'short' }).expect(400);
    await post('reset', { token, password: 'the second password' }).expect(204);
    await post('reset', { token, password: 'the third password' }).expect(400);
    expect((await oldDevice.get('/api/auth/me')).body.user).toBeNull();
    await post('login', account).expect(401);
    await post('login', { ...account, password: 'the second password' }).expect(200);
  });

  it('refuses expired links', async () => {
    t.emails.length = 0;
    await post('forgot', { email: account.email }).expect(204);
    await expect.poll(() => t.emails.length).toBe(1);
    await t.db.query(`update email_tokens set expires_at = now() - interval '1 second'`);
    await post('reset', { token: linkIn(t.emails[0]!.text), password: 'the fourth password' }).expect(400);
  });

  it('does not reveal whether an account exists', async () => {
    t.emails.length = 0;
    await post('forgot', { email: 'nobody@example.com' }).expect(204);
    expect(t.emails).toEqual([]);
  });

  it('never prints links to the log in production', () => {
    const production = { ...env, NODE_ENV: 'production', DATABASE_URL: 'postgres://x', APP_URL: 'https://x.example' };
    expect(createMailer(loadConfig(production))).toBeNull();
  });
});

describe('letting guests in', () => {
  const ask = (code: string, name: string, requestKey?: string) =>
    t.guest().post(`/api/meetings/${code}/join`).send({ name, requestKey });

  it('makes a removed guest wait for the host', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const base = `/api/meetings/${code}`;
    const ben = await t.join(t.guest(), code, 'Ben');
    await host.delete(`${base}/participants/${ben.identity}`).expect(204);

    const again = await ask(code, 'Not Ben').expect(202);
    expect(again.body.token).toBeUndefined();
    const { requestKey } = again.body;
    await ask(code, 'Not Ben', requestKey).expect(202);
    const { approval, waiting } = (await host.get(`${base}/requests`).expect(200)).body;
    expect(approval).toBe(true);
    expect(waiting).toMatchObject([{ name: 'Not Ben' }]);

    await host.post(`${base}/requests/${waiting[0].id}`).send({ admit: false }).expect(204);
    await ask(code, 'Not Ben', requestKey).expect(403);
    expect((await t.join(host, code)).role).toBe('host');
  });

  it('admits once, under the approved name', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const base = `/api/meetings/${code}`;
    await host.put(`${base}/approval`).send({ enabled: true }).expect(204);
    const { requestKey } = (await ask(code, 'Cy').expect(202)).body;
    const [{ id }] = (await host.get(`${base}/requests`)).body.waiting;
    await host.post(`${base}/requests/${id}`).send({ admit: true }).expect(204);
    const joined = await ask(code, 'Asha (host)', requestKey).expect(201);
    expect(JSON.parse(Buffer.from(joined.body.token.split('.')[1], 'base64url').toString()).name).toBe('Cy');
    await ask(code, 'Cy', requestKey).expect(202);
  });

  it('lets only the host decide', async () => {
    const host = await t.signedIn();
    const other = await t.signedIn('Mallory');
    const code = await t.createMeeting(host);
    await other.get(`/api/meetings/${code}/requests`).expect(403);
    await other.put(`/api/meetings/${code}/approval`).send({ enabled: false }).expect(403);
    await other.post(`/api/meetings/${code}/requests/x`).send({ admit: true }).expect(403);
  });
});
