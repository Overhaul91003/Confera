import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Db } from './db.js';
import { HttpError } from './http.js';
import type { LivekitGateway, RecordingState } from './livekit.js';

interface OpenRecording {
  id: string;
  egress_id: string | null;
  stale: boolean;
}

export function createRecordings(db: Db, livekit: LivekitGateway, log: Logger) {
  /** Applies a status from LiveKit. Finished recordings never change, and "stopping" never goes back to "active". */
  async function apply(state: RecordingState) {
    await db.query(
      `update recordings set status = $2, duration_ms = coalesce($3, duration_ms), size_bytes = coalesce($4, size_bytes)
       where egress_id = $1 and status in ('starting', 'active', 'stopping')
         and not (status = 'stopping' and $2 in ('starting', 'active'))
         and not (status = 'active' and $2 = 'starting')`,
      [state.egressId, state.status, state.durationMs, state.sizeBytes],
    );
  }

  async function findOpen(meetingId: string) {
    const [open] = await db.query<OpenRecording>(
      `select id, egress_id, created_at < now() - interval '2 minutes' as stale from recordings
       where meeting_id = $1 and status in ('starting', 'active', 'stopping')`,
      [meetingId],
    );
    return open;
  }

  const fail = (id: string) => db.query(`update recordings set status = 'failed' where id = $1`, [id]);

  /** Webhooks can be lost, so ask LiveKit directly before trusting a recording that looks open. */
  async function reconcile(meetingId: string) {
    const open = await findOpen(meetingId);
    if (!open) return;
    if (!open.egress_id) {
      if (open.stale) await fail(open.id);
      return;
    }
    const state = await livekit.getRecording(open.egress_id);
    if (state) await apply(state);
    else await fail(open.id);
  }

  return {
    apply,
    reconcile,

    async start(meetingId: string) {
      await reconcile(meetingId);
      const id = randomUUID();
      const [created] = await db.query(
        `insert into recordings (id, meeting_id, status, file_key) values ($1, $2, 'starting', $3)
         on conflict do nothing returning id`,
        [id, meetingId, `${id}.mp4`],
      );
      if (!created) throw new HttpError(409, 'This meeting is already being recorded');
      try {
        const state = await livekit.startRecording(meetingId, `${id}.mp4`);
        await db.query('update recordings set egress_id = $2 where id = $1', [id, state.egressId]);
      } catch (error) {
        await fail(id);
        log.error({ err: error }, 'could not start recording');
        throw new HttpError(502, 'Recording couldn’t start. Check that the recording service is running.');
      }
      return id;
    },

    async stop(meetingId: string) {
      const open = await findOpen(meetingId);
      if (!open) throw new HttpError(409, 'This meeting is not being recorded');
      if (!open.egress_id) throw new HttpError(409, 'The recording is still starting. Try again in a moment.');
      try {
        await livekit.stopRecording(open.egress_id);
      } catch (error) {
        // It may already have ended on its own.
        await reconcile(meetingId);
        if (await findOpen(meetingId)) throw error;
        return;
      }
      await db.query(`update recordings set status = 'stopping' where id = $1 and status in ('starting', 'active')`, [open.id]);
    },
  };
}

export type Recordings = ReturnType<typeof createRecordings>;
