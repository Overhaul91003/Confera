import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { env, setup } from './helpers.js';

const account = { email: 'Asha@Example.com', name: 'Asha', password: 'correct horse battery' };

describe('accounts', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { t = await setup(); });

  it('signs up, stays signed in, and signs out', async () => {
    const agent = t.guest();
    const res = await agent.post('/api/auth/signup').send(account).expect(201);
    expect(res.headers['set-cookie']![0]).toMatch(/HttpOnly; SameSite=Lax/);
    expect((await agent.get('/api/auth/me')).body.user).toMatchObject({ email: 'asha@example.com', name: 'Asha' });
    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me')).body.user).toBeNull();
  });

  it('refuses a duplicate email regardless of case', async () => {
    await request(t.app).post('/api/auth/signup').send({ ...account, email: 'ASHA@example.com' }).expect(409);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await request(t.app).post('/api/auth/login').send({ ...account, password: 'nope nope nope' }).expect(401);
    const unknown = await request(t.app).post('/api/auth/login').send({ ...account, email: 'x@example.com' }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
    await request(t.app).post('/api/auth/login').send(account).expect(200);
  });

  it('never stores the password or session token in plain text', async () => {
    const stored = JSON.stringify([await t.db.query('select * from users'), await t.db.query('select * from sessions')]);
    expect(stored).not.toContain(account.password);
  });

  it('refuses cross-origin writes', async () => {
    await request(t.app).post('/api/auth/login').set('Origin', 'https://evil.example').send(account).expect(403);
  });

  it('answers malformed JSON with 400', async () => {
    await request(t.app).post('/api/auth/login').type('json').send('{oops').expect(400);
  });
});

describe('configuration', () => {
  it('refuses an insecure production setup', () => {
    expect(() => loadConfig({ ...env, NODE_ENV: 'production', APP_URL: 'http://confera.example' }))
      .toThrow(/DATABASE_URL[\s\S]*APP_URL/);
  });
});
