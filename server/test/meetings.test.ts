import { beforeAll, describe, expect, it } from 'vitest';
import { setup } from './helpers.js';

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

describe('meetings', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { t = await setup(); });

  it('needs an account to create, but only a name to join', async () => {
    await t.guest().post('/api/meetings').send({}).expect(401);
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    expect(code).toMatch(/^[a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3}$/);
    expect((await t.join(host, code)).role).toBe('host');
    const guest = await t.join(t.guest(), code, 'Ben');
    expect(guest.role).toBe('guest');
    const claims = JSON.parse(Buffer.from(guest.token.split('.')[1]!, 'base64url').toString());
    expect(claims).toMatchObject({ name: 'Ben', video: { room: await t.roomOf(code), canPublishData: false } });
    expect(claims.video.roomAdmin).toBeUndefined();
    await t.guest().post(`/api/meetings/${code}/join`).send({ name: '  ' }).expect(400);
    await t.guest().get('/api/meetings/nope').expect(404);
  });

  it('lists only my own and attended meetings', async () => {
    const host = await t.signedIn();
    const other = await t.signedIn('Ben');
    const code = await t.createMeeting(host, 'Private');
    expect((await other.get('/api/meetings')).body.meetings).toEqual([]);
    await t.join(other, code);
    expect((await other.get('/api/meetings')).body.meetings).toMatchObject([{ title: 'Private', isHost: false }]);
  });

  it('delivers chat to everyone and keeps it for late joiners', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    const ben = await t.join(t.guest(), code, 'Ben');
    const sent = await t.guest().post(`/api/meetings/${code}/messages`).set(bearer(ben.key)).send({ body: ' hello ' }).expect(201);
    expect(sent.body.message).toMatchObject({ senderName: 'Ben', senderId: ben.identity, body: 'hello' });
    expect(t.calls).toContainEqual(['broadcast', await t.roomOf(code), 'chat', expect.objectContaining({ body: 'hello' })]);
    const late = await t.join(t.guest(), code, 'Cy');
    const history = await t.guest().get(`/api/meetings/${code}/messages`).set(bearer(late.key)).expect(200);
    expect(history.body.messages.map((m: { body: string }) => m.body)).toEqual(['hello']);
  });

  it('keeps chat private to the meeting', async () => {
    const host = await t.signedIn();
    const [a, b] = [await t.createMeeting(host), await t.createMeeting(host)];
    const inA = await t.join(t.guest(), a);
    await t.guest().get(`/api/meetings/${b}/messages`).set(bearer(inA.key)).expect(401);
    await t.guest().get(`/api/meetings/${a}/messages`).expect(401);
  });

  it('reserves host actions for the host', async () => {
    const host = await t.signedIn();
    const other = await t.signedIn('Mallory');
    const code = await t.createMeeting(host);
    const ben = await t.join(t.guest(), code, 'Ben');
    const base = `/api/meetings/${code}`;
    for (const [who, status] of [[t.guest(), 401], [other, 403]] as const) {
      await who.post(`${base}/end`).expect(status);
      await who.post(`${base}/recording`).expect(status);
      await who.delete(`${base}/recording`).expect(status);
      await who.get(`${base}/history`).expect(status);
      await who.post(`${base}/participants/${ben.identity}/mute`).expect(status);
      await who.delete(`${base}/participants/${ben.identity}`).expect(status);
    }
    const room = await t.roomOf(code);
    await host.post(`${base}/participants/${ben.identity}/mute`).expect(204);
    await host.delete(`${base}/participants/${ben.identity}`).expect(204);
    expect(t.calls).toContainEqual(['muteMicrophone', room, ben.identity]);
    expect(t.calls).toContainEqual(['removeParticipant', room, ben.identity]);
    await t.guest().get(`${base}/messages`).set(bearer(ben.key)).expect(401);
  });

  it('closes the room when the host ends the meeting', async () => {
    const host = await t.signedIn();
    const code = await t.createMeeting(host);
    await host.post(`/api/meetings/${code}/end`).expect(204);
    expect(t.calls).toContainEqual(['closeRoom', await t.roomOf(code)]);
    await t.guest().post(`/api/meetings/${code}/join`).send({ name: 'Ben' }).expect(410);
  });
});
