import { randomInt, randomUUID } from 'node:crypto';
import { Router, type Request, type RequestHandler } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import { createAdmission } from './admission.js';
import { hashSecret, newSecret, type Auth } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError, parse } from './http.js';
import type { LivekitGateway } from './livekit.js';
import type { Recordings } from './recordings.js';
import { sendRecording } from './storage.js';

interface Meeting {
  id: string;
  code: string;
  title: string;
  owner_id: string;
  created_at: Date;
  ended_at: Date | null;
  approval: boolean;
}

// No vowels or look-alike characters: easy to read aloud and never spells a word.
const ALPHABET = 'bcdfghjkmnpqrstvwxyz23456789';
const randomChars = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const newCode = () => `${randomChars(3)}-${randomChars(4)}-${randomChars(3)}`;

const createBody = z.object({ title: z.string().trim().max(80, 'Title is too long').default('') });
const joinBody = z.object({
  name: z.string({ error: 'Enter your name' }).trim().min(1, 'Enter your name').max(60, 'Name is too long'),
  requestKey: z.string().max(200).optional(),
});
const messageBody = z.object({
  body: z.string({ error: 'Write a message' }).trim().min(1, 'Write a message').max(2000, 'Message is too long'),
});

interface Deps {
  db: Db;
  config: Config;
  auth: Auth;
  livekit: LivekitGateway;
  recordings: Recordings;
  log: Logger;
  limits: { join: RequestHandler; chat: RequestHandler; create: RequestHandler };
}

export function meetingRouter({ db, config, auth, livekit, recordings, log, limits }: Deps) {
  const router = Router();
  const admission = createAdmission(db);

  async function findMeeting(req: Request): Promise<Meeting> {
    const [meeting] = await db.query<Meeting>('select * from meetings where code = $1', [req.params.code]);
    if (!meeting) throw new HttpError(404, 'We couldn’t find that meeting. Check the link.');
    return meeting;
  }

  async function requireHost(req: Request): Promise<Meeting> {
    const user = await auth.requireUser(req);
    const meeting = await findMeeting(req);
    if (meeting.owner_id !== user.id) throw new HttpError(403, 'Only the host can do that');
    return meeting;
  }

  async function requireLiveHost(req: Request): Promise<Meeting> {
    const meeting = await requireHost(req);
    if (meeting.ended_at) throw new HttpError(410, 'This meeting has ended');
    return meeting;
  }

  /** Chat access: the key handed out when this person joined this meeting. */
  async function requireParticipant(req: Request) {
    const key = req.get('authorization')?.replace(/^Bearer /, '') ?? '';
    const [participant] = await db.query<{ id: string; name: string; meeting_id: string; ended_at: Date | null }>(
      `select p.id, p.name, p.meeting_id, m.ended_at from participants p join meetings m on m.id = p.meeting_id
       where p.key_hash = $1 and p.revoked_at is null and m.code = $2`,
      [hashSecret(key), req.params.code],
    );
    if (!participant) throw new HttpError(401, 'Join the meeting to use chat');
    return participant;
  }

  /** Hides LiveKit's own errors from users but keeps them in the logs. */
  async function callLivekit<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      log.error({ err: error }, 'LiveKit request failed');
      throw new HttpError(502, 'The call service isn’t responding. Try again in a moment.');
    }
  }

  /**
   * Guests wait for the host from now on. Passes handed out earlier but not in use right now stop working,
   * so nobody can keep a spare one to slip back in or read the chat.
   */
  async function closeDoor(meeting: Meeting) {
    await db.query('update meetings set approval = true where id = $1', [meeting.id]);
    const present = await callLivekit(livekit.listParticipants(meeting.id));
    await db.query(
      `update participants set revoked_at = now()
       where meeting_id = $1 and role = 'guest' and revoked_at is null and not (id::text = any($2::text[]))`,
      [meeting.id, present],
    );
  }

  router.get('/', async (req, res) => {
    const user = await auth.requireUser(req);
    const meetings = await db.query(
      `select m.code, m.title, m.created_at as "createdAt", m.ended_at as "endedAt", m.owner_id = $1 as "isHost",
         (select count(*)::int from participants p where p.meeting_id = m.id and p.joined_at is not null and p.left_at is null) as "activeCount"
       from meetings m
       where m.owner_id = $1 or exists (select 1 from participants p where p.meeting_id = m.id and p.user_id = $1)
       order by m.created_at desc limit 100`,
      [user.id],
    );
    res.json({ meetings });
  });

  router.post('/', limits.create, async (req, res) => {
    const user = await auth.requireUser(req);
    const { title } = parse(createBody, req.body);
    const [meeting] = await db.query<{ code: string }>(
      'insert into meetings (id, code, title, owner_id) values ($1, $2, $3, $4) returning code',
      [randomUUID(), newCode(), title || `${user.name}’s meeting`, user.id],
    );
    res.status(201).json({ code: meeting!.code });
  });

  /** What someone with the link sees before joining. */
  router.get('/:code', limits.join, async (req, res) => {
    const meeting = await findMeeting(req);
    const user = await auth.currentUser(req);
    res.json({
      code: meeting.code, title: meeting.title, endedAt: meeting.ended_at, isHost: user?.id === meeting.owner_id,
    });
  });

  router.post('/:code/join', limits.join, async (req, res) => {
    const { name: requestedName, requestKey } = parse(joinBody, req.body);
    const meeting = await findMeeting(req);
    if (meeting.ended_at) throw new HttpError(410, 'This meeting has ended');
    const user = await auth.currentUser(req);
    const role = user?.id === meeting.owner_id ? 'host' : 'guest';
    let name = requestedName;
    if (meeting.approval && role === 'guest') {
      const answer = await admission.check(meeting.id, name, requestKey);
      if (!answer.admitted) {
        res.status(202).json({ waiting: true, requestKey: answer.requestKey });
        return;
      }
      name = answer.name;
    }
    const id = randomUUID();
    const key = newSecret();
    await callLivekit(livekit.ensureRoom(meeting.id));
    await db.query(
      `insert into participants (id, meeting_id, user_id, name, role, key_hash) values ($1, $2, $3, $4, $5, $6)`,
      [id, meeting.id, user?.id ?? null, name, role, hashSecret(key)],
    );
    const token = await livekit.createToken({ room: meeting.id, identity: id, name, role });
    res.status(201).json({ token, serverUrl: config.livekit.url, identity: id, key, role, title: meeting.title });
  });

  router.get('/:code/messages', async (req, res) => {
    const participant = await requireParticipant(req);
    const messages = await db.query(
      `select * from (
         select id, participant_id as "senderId", sender_name as "senderName", body, created_at as "sentAt"
         from messages where meeting_id = $1 order by created_at desc limit 200
       ) recent order by "sentAt"`,
      [participant.meeting_id],
    );
    res.json({ messages });
  });

  router.post('/:code/messages', limits.chat, async (req, res) => {
    const participant = await requireParticipant(req);
    if (participant.ended_at) throw new HttpError(410, 'This meeting has ended');
    const { body } = parse(messageBody, req.body);
    const [message] = await db.query(
      `insert into messages (id, meeting_id, participant_id, sender_name, body) values ($1, $2, $3, $4, $5)
       returning id, participant_id as "senderId", sender_name as "senderName", body, created_at as "sentAt"`,
      [randomUUID(), participant.meeting_id, participant.id, participant.name, body],
    );
    // Already saved, so a failed broadcast only delays it until the others next load the history.
    await livekit.broadcast(participant.meeting_id, 'chat', message).catch((err) => log.error({ err }, 'chat broadcast failed'));
    res.status(201).json({ message });
  });

  router.post('/:code/participants/:identity/mute', async (req, res) => {
    const meeting = await requireLiveHost(req);
    await callLivekit(livekit.muteMicrophone(meeting.id, String(req.params.identity)));
    res.status(204).end();
  });

  router.delete('/:code/participants/:identity', async (req, res) => {
    const meeting = await requireLiveHost(req);
    const identity = String(req.params.identity);
    await db.query('update participants set revoked_at = now() where id::text = $1 and meeting_id = $2', [identity, meeting.id]);
    await callLivekit(livekit.removeParticipant(meeting.id, identity));
    // Guests have no account to block, so from now on the host decides who comes in.
    await closeDoor(meeting);
    res.status(204).end();
  });

  router.get('/:code/requests', async (req, res) => {
    const meeting = await requireLiveHost(req);
    res.json({ approval: meeting.approval, waiting: await admission.waiting(meeting.id) });
  });

  router.post('/:code/requests/:id', async (req, res) => {
    const meeting = await requireLiveHost(req);
    const { admit } = parse(z.object({ admit: z.boolean() }), req.body);
    await admission.decide(meeting.id, String(req.params.id), admit);
    res.status(204).end();
  });

  router.put('/:code/approval', async (req, res) => {
    const meeting = await requireLiveHost(req);
    const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
    if (enabled) await closeDoor(meeting);
    else await db.query('update meetings set approval = false where id = $1', [meeting.id]);
    res.status(204).end();
  });

  router.post('/:code/end', async (req, res) => {
    const meeting = await requireHost(req);
    await db.query('update meetings set ended_at = coalesce(ended_at, now()) where id = $1', [meeting.id]);
    await callLivekit(livekit.closeRoom(meeting.id));
    res.status(204).end();
  });

  router.post('/:code/recording', async (req, res) => {
    const meeting = await requireLiveHost(req);
    if (!config.storage) throw new HttpError(501, 'Recording isn’t set up on this server');
    await callLivekit(recordings.start(meeting.id));
    res.status(201).end();
  });

  router.delete('/:code/recording', async (req, res) => {
    const meeting = await requireHost(req);
    await callLivekit(recordings.stop(meeting.id));
    res.status(204).end();
  });

  router.get('/:code/history', async (req, res) => {
    const meeting = await requireHost(req);
    await recordings.reconcile(meeting.id).catch((err) => log.warn({ err }, 'recording status check failed'));
    const attendance = await db.query(
      `select id, name, role, joined_at as "joinedAt", left_at as "leftAt" from participants
       where meeting_id = $1 and joined_at is not null order by joined_at`,
      [meeting.id],
    );
    const files = await db.query(
      `select id, status, created_at as "createdAt", duration_ms::float8 as "durationMs", size_bytes::float8 as "sizeBytes"
       from recordings where meeting_id = $1 order by created_at`,
      [meeting.id],
    );
    res.json({
      code: meeting.code, title: meeting.title, createdAt: meeting.created_at, endedAt: meeting.ended_at,
      attendance, recordings: files,
    });
  });

  router.get('/:code/recordings/:id', async (req, res) => {
    const meeting = await requireHost(req);
    const [recording] = await db.query<{ file_key: string }>(
      `select file_key from recordings where id::text = $1 and meeting_id = $2 and status = 'ready'`,
      [req.params.id, meeting.id],
    );
    if (!recording || !config.storage) throw new HttpError(404, 'Recording not found');
    await sendRecording(config.storage, recording.file_key, `confera-${meeting.code}.mp4`, res);
  });

  return router;
}
