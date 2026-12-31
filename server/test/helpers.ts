import { pino } from 'pino';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createLivekit, type LivekitGateway, type RecordingState } from '../src/livekit.js';

export const env = {
  NODE_ENV: 'test', APP_URL: 'http://localhost:5173', LIVEKIT_URL: 'ws://localhost:7880',
  LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'a-test-secret-that-is-long-enough', RECORDINGS_DIR: './nowhere',
};

export async function setup(overrides: Record<string, string> = {}, databaseUrl?: string) {
  const config = loadConfig({ ...env, ...overrides });
  const db = await openDb({ url: databaseUrl });
  const calls: unknown[][] = [];
  const egress = new Map<string, RecordingState>();
  /** Who LiveKit says is in the call. */
  const present = new Set<string>();
  let started = 0;
  const real = createLivekit(config);
  const record = (name: string) => async (...args: unknown[]) => void calls.push([name, ...args]);
  const livekit: LivekitGateway = {
    createToken: real.createToken,
    readWebhook: real.readWebhook,
    ensureRoom: record('ensureRoom'),
    closeRoom: record('closeRoom'),
    removeParticipant: record('removeParticipant'),
    listParticipants: async () => [...present],
    muteMicrophone: record('muteMicrophone'),
    broadcast: record('broadcast'),
    async startRecording(room, fileKey) {
      calls.push(['startRecording', room, fileKey]);
      const state: RecordingState = { egressId: `EG_${++started}`, status: 'starting', durationMs: null, sizeBytes: null };
      egress.set(state.egressId, state);
      return state;
    },
    stopRecording: record('stopRecording'),
    getRecording: async (id) => egress.get(id) ?? null,
  };
  const emails: { to: string; subject: string; text: string }[] = [];
  const mailer = { send: async (to: string, subject: string, text: string) => void emails.push({ to, subject, text }) };
  const app = createApp({ config, db, livekit, mailer, log: pino({ level: 'silent' }) });

  let users = 0;
  async function signedIn(name = 'Asha') {
    const agent = request.agent(app);
    await agent.post('/api/auth/signup')
      .send({ email: `user${++users}-${Date.now()}@example.com`, name, password: 'correct horse battery' }).expect(201);
    return agent;
  }
  async function createMeeting(agent: request.Agent, title = 'Standup'): Promise<string> {
    return (await agent.post('/api/meetings').send({ title }).expect(201)).body.code;
  }
  async function join(who: request.Agent, code: string, name = 'Guest') {
    return (await who.post(`/api/meetings/${code}/join`).send({ name }).expect(201)).body as
      { token: string; identity: string; key: string; role: string };
  }
  const roomOf = async (code: string) =>
    (await db.query<{ id: string }>('select id from meetings where code = $1', [code]))[0]!.id;
  return { app, emails, present, db, calls, egress, livekit, signedIn, createMeeting, join, roomOf, guest: () => request.agent(app) };
}
