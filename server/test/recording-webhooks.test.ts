import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AccessToken } from 'livekit-server-sdk';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { env, setup } from './helpers.js';

describe('recordings and webhooks', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'confera-'));
    t = await setup({ RECORDINGS_DIR: dir });
  });

  async function webhook(event: object, secret = env.LIVEKIT_API_SECRET) {
    const body = JSON.stringify(event);
    const token = new AccessToken(env.LIVEKIT_API_KEY, secret);
    token.sha256 = createHash('sha256').update(body).digest('base64');
    return request(t.app).post('/api/livekit/webhook').set('Authorization', await token.toJwt())
      .set('Content-Type', 'application/webhook+json').send(body);
  }
  const statuses = async (code: string) =>
    (await t.db.query<{ status: string }>(
      'select r.status from recordings r join meetings m on m.id = r.meeting_id where m.code = $1', [code])).map((r) => r.status);

  it('starts exactly one recording when clicked twice at once', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const results = await Promise.all([1, 2, 3].map(() => host.post(`/api/meetings/${code}/recording`)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await statuses(code)).toEqual(['starting']);
  });

  it('tracks a recording to completion and lets only the host download it', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    await host.post(`/api/meetings/${code}/recording`).expect(201);
    const [row] = await t.db.query<{ id: string; egress_id: string; file_key: string }>(
      'select r.* from recordings r join meetings m on m.id = r.meeting_id where m.code = $1', [code]);
    await host.delete(`/api/meetings/${code}/recording`).expect(204);
    const done = { event: 'egress_ended', egressInfo: {
      egressId: row!.egress_id, status: 'EGRESS_COMPLETE', fileResults: [{ duration: '65000000000', size: '4' }] } };
    expect((await webhook(done)).status).toBe(204);
    // A late "active" update must not reopen it.
    await webhook({ event: 'egress_updated', egressInfo: { egressId: row!.egress_id, status: 'EGRESS_ACTIVE' } });
    const history = await host.get(`/api/meetings/${code}/history`).expect(200);
    expect(history.body.recordings).toMatchObject([{ status: 'ready', durationMs: 65000, sizeBytes: 4 }]);

    await writeFile(path.join(dir, row!.file_key), 'data');
    const url = `/api/meetings/${code}/recordings/${row!.id}`;
    await t.guest().get(url).expect(401);
    const file = await host.get(url).expect(200);
    expect(file.headers['content-disposition']).toContain(`confera-${code}.mp4`);
  });

  it('allows a new recording when LiveKit lost track of the old one', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    await host.post(`/api/meetings/${code}/recording`).expect(201);
    t.egress.clear();
    await host.post(`/api/meetings/${code}/recording`).expect(201);
    expect((await statuses(code)).sort()).toEqual(['failed', 'starting']);
  });

  it('frees the slot when LiveKit refuses to record', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const original = t.livekit.startRecording;
    t.livekit.startRecording = () => Promise.reject(new Error('no egress'));
    await host.post(`/api/meetings/${code}/recording`).expect(502);
    t.livekit.startRecording = original;
    await host.post(`/api/meetings/${code}/recording`).expect(201);
  });

  it('rejects unsigned and wrongly signed webhooks', async () => {
    await request(t.app).post('/api/livekit/webhook').send({ event: 'room_finished' }).expect(401);
    expect((await webhook({ event: 'room_finished' }, 'some-other-secret-of-decent-length')).status).toBe(401);
  });

  it('records attendance from webhooks, tolerating repeats and unknown participants', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const room = { name: await t.roomOf(code) };
    const [ben, cy] = [await t.join(t.guest(), code, 'Ben'), await t.join(t.guest(), code, 'Cy')];
    const joined = (identity: string, createdAt: string) => webhook({ event: 'participant_joined', room, participant: { identity }, createdAt });
    await joined(ben.identity, '1000');
    await joined(ben.identity, '1005');
    await joined(cy.identity, '1010');
    expect((await joined('EG_recorder', '1011')).status).toBe(204);
    await webhook({ event: 'participant_left', room, participant: { identity: ben.identity }, createdAt: '1060' });
    await webhook({ event: 'room_finished', room, createdAt: '1100' });
    const { attendance } = (await host.get(`/api/meetings/${code}/history`)).body;
    const seconds = attendance.map((a: { name: string; joinedAt: string; leftAt: string }) =>
      [a.name, Date.parse(a.joinedAt) / 1000, Date.parse(a.leftAt) / 1000]);
    expect(seconds).toEqual([['Ben', 1000, 1060], ['Cy', 1010, 1100]]);
  });

  it('puts a removed guest out again if they reconnect with their old token', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const room = await t.roomOf(code);
    const ben = await t.join(t.guest(), code, 'Ben');
    await host.delete(`/api/meetings/${code}/participants/${ben.identity}`).expect(204);
    t.calls.length = 0;
    await webhook({ event: 'participant_joined', room: { name: room }, participant: { identity: ben.identity } });
    expect(t.calls).toEqual([['removeParticipant', room, ben.identity]]);
  });

  it('closes a room reopened after the meeting ended', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const room = await t.roomOf(code);
    await host.post(`/api/meetings/${code}/end`).expect(204);
    t.calls.length = 0;
    await webhook({ event: 'room_started', room: { name: room } });
    expect(t.calls).toEqual([['closeRoom', room]]);
  });
});
