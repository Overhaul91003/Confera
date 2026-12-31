import express, { Router } from 'express';
import type { Db } from './db.js';
import { HttpError } from './http.js';
import type { LivekitEvent, LivekitGateway } from './livekit.js';
import type { Recordings } from './recordings.js';

/** Must be mounted before the JSON body parser: the signature covers the raw body. */
export function webhookRouter(db: Db, livekit: LivekitGateway, recordings: Recordings) {
  // Identities and room names are compared as text because recorders join with ids that aren't UUIDs.
  async function handle(event: LivekitEvent) {
    switch (event.type) {
      case 'joined':
        await db.query(
          `update participants set joined_at = coalesce(joined_at, $3)
           where id::text = $1 and meeting_id::text = $2`,
          [event.identity, event.room, event.at],
        );
        // Someone the host removed could still hold a valid token for a few minutes.
        if ((await db.query('select 1 from participants where id::text = $1 and revoked_at is not null', [event.identity]))[0]) {
          await livekit.removeParticipant(event.room, event.identity);
        }
        return;
      case 'left':
        await db.query(
          `update participants set left_at = greatest(left_at, $3)
           where id::text = $1 and meeting_id::text = $2`,
          [event.identity, event.room, event.at],
        );
        return;
      case 'room_started': {
        // A token issued just before the meeting ended could otherwise reopen the room.
        const [ended] = await db.query(`select 1 from meetings where id::text = $1 and ended_at is not null`, [event.room]);
        if (ended) await livekit.closeRoom(event.room);
        return;
      }
      case 'room_finished':
        await db.query(
          `update participants set left_at = $2
           where meeting_id::text = $1 and joined_at is not null and left_at is null and joined_at <= $2`,
          [event.room, event.at],
        );
        return;
      case 'recording':
        await recordings.apply(event.state);
        return;
    }
  }

  const router = Router();
  router.post('/', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    let event: LivekitEvent;
    try {
      event = await livekit.readWebhook(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '', req.get('authorization'));
    } catch {
      throw new HttpError(401, 'Invalid webhook signature');
    }
    await handle(event);
    res.status(204).end();
  });
  return router;
}
