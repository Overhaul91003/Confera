import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { setup } from './helpers.js';

const url = process.env.TEST_DATABASE_URL;

// The other tests use embedded Postgres; this one covers the real driver and real concurrency.
describe.skipIf(!url)('real PostgreSQL', () => {
  it('migrates safely when several instances start together', async () => {
    const all = await Promise.all([1, 2, 3].map(() => openDb({ url })));
    expect((await all[0]!.query('select name from schema_migrations')).length).toBeGreaterThan(0);
    await Promise.all(all.map((db) => db.close()));
  });

  it('runs a meeting and allows only one recording at a time', async () => {
    const t = await setup({}, url);
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const ben = await t.join(t.guest(), code, 'Ben');
    await t.guest().post(`/api/meetings/${code}/messages`).set({ Authorization: `Bearer ${ben.key}` }).send({ body: 'hi' }).expect(201);
    const starts = await Promise.all(Array.from({ length: 8 }, () => host.post(`/api/meetings/${code}/recording`)));
    expect(starts.filter((r) => r.status === 201)).toHaveLength(1);
    expect(starts.filter((r) => r.status === 409)).toHaveLength(7);
    expect((await host.get(`/api/meetings/${code}/history`).expect(200)).body.recordings).toHaveLength(1);
    await t.db.close();
  });

  it('cancels spare passes and rejects unstorable characters', async () => {
    const t = await setup({}, url);
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const [inCall, spare] = [await t.join(t.guest(), code), await t.join(t.guest(), code)];
    t.present.add(inCall.identity);
    await host.put(`/api/meetings/${code}/approval`).send({ enabled: true }).expect(204);
    const chat = (key: string) => t.guest().get(`/api/meetings/${code}/messages`).set('Authorization', `Bearer ${key}`);
    await chat(spare.key).expect(401);
    await chat(inCall.key).expect(200);
    await t.guest().get('/api/meetings/%00').expect(400);
    await t.db.close();
  });
});
