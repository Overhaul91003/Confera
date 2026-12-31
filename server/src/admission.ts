import { randomUUID } from 'node:crypto';
import { hashSecret, newSecret } from './auth.js';
import type { Db } from './db.js';
import { HttpError } from './http.js';

export type Admission = { admitted: true; name: string } | { admitted: false; requestKey: string };

/** The waiting room: guests ask to join, keep checking in, and the host admits or declines them. */
export function createAdmission(db: Db) {
  return {
    async check(meetingId: string, name: string, requestKey?: string): Promise<Admission> {
      if (requestKey) {
        const [request] = await db.query<{ id: string; name: string; status: string }>(
          'update join_requests set seen_at = now() where key_hash = $1 and meeting_id = $2 returning id, name, status',
          [hashSecret(requestKey), meetingId],
        );
        if (request?.status === 'waiting') return { admitted: false, requestKey };
        if (request?.status === 'denied') throw new HttpError(403, 'The host didn’t let you in');
        if (request) {
          // Good for one entry, under the name the host approved.
          const [used] = await db.query('delete from join_requests where id = $1 returning id', [request.id]);
          if (used) return { admitted: true, name: request.name };
        }
      }
      const key = newSecret();
      await db.query('insert into join_requests (id, meeting_id, name, key_hash) values ($1, $2, $3, $4)', [
        randomUUID(), meetingId, name, hashSecret(key),
      ]);
      return { admitted: false, requestKey: key };
    },

    /** Only people still waiting: a closed tab stops checking in and drops off the list. */
    waiting: (meetingId: string) =>
      db.query<{ id: string; name: string }>(
        `select id, name from join_requests
         where meeting_id = $1 and status = 'waiting' and seen_at > now() - interval '15 seconds' order by created_at limit 50`,
        [meetingId],
      ),

    async decide(meetingId: string, requestId: string, admit: boolean) {
      const [request] = await db.query(
        `update join_requests set status = $3 where id::text = $1 and meeting_id = $2 and status = 'waiting' returning id`,
        [requestId, meetingId, admit ? 'admitted' : 'denied'],
      );
      if (!request) throw new HttpError(404, 'They’re no longer waiting');
    },
  };
}
