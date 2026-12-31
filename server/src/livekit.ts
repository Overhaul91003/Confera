import {
  AccessToken, DataPacket_Kind, EgressClient, EgressStatus, EncodedFileOutput, EncodedFileType,
  RoomServiceClient, S3Upload, WebhookReceiver, type EgressInfo,
} from 'livekit-server-sdk';
import type { Config } from './config.js';

export type RecordingStatus = 'starting' | 'active' | 'stopping' | 'ready' | 'failed';

export interface RecordingState {
  egressId: string;
  status: RecordingStatus;
  durationMs: number | null;
  sizeBytes: number | null;
}

export type LivekitEvent =
  | { type: 'joined' | 'left'; room: string; identity: string; at: Date }
  | { type: 'room_started' | 'room_finished'; room: string; at: Date }
  | { type: 'recording'; state: RecordingState }
  | { type: 'ignored' };

/** Everything the app needs from LiveKit. Tests replace it with a fake. */
export interface LivekitGateway {
  createToken(input: { room: string; identity: string; name: string; role: string }): Promise<string>;
  ensureRoom(room: string): Promise<void>;
  closeRoom(room: string): Promise<void>;
  removeParticipant(room: string, identity: string): Promise<void>;
  /** Identities of everyone in the call right now. */
  listParticipants(room: string): Promise<string[]>;
  muteMicrophone(room: string, identity: string): Promise<void>;
  broadcast(room: string, topic: string, payload: unknown): Promise<void>;
  startRecording(room: string, fileKey: string): Promise<RecordingState>;
  stopRecording(egressId: string): Promise<void>;
  getRecording(egressId: string): Promise<RecordingState | null>;
  /** Throws if the signature is missing or wrong. */
  readWebhook(body: string, authorization: string | undefined): Promise<LivekitEvent>;
}

const STATUS: Record<EgressStatus, RecordingStatus> = {
  [EgressStatus.EGRESS_STARTING]: 'starting',
  [EgressStatus.EGRESS_ACTIVE]: 'active',
  [EgressStatus.EGRESS_ENDING]: 'stopping',
  [EgressStatus.EGRESS_COMPLETE]: 'ready',
  [EgressStatus.EGRESS_LIMIT_REACHED]: 'ready',
  [EgressStatus.EGRESS_FAILED]: 'failed',
  [EgressStatus.EGRESS_ABORTED]: 'failed',
};

function toState(info: EgressInfo): RecordingState {
  const file = info.fileResults[0];
  return {
    egressId: info.egressId,
    status: STATUS[info.status] ?? 'failed',
    durationMs: file?.duration ? Number(file.duration / 1_000_000n) : null,
    sizeBytes: file?.size ? Number(file.size) : null,
  };
}

const isNotFound = (error: unknown) =>
  typeof error === 'object' && error !== null &&
  ((error as { status?: number }).status === 404 || (error as { code?: string }).code === 'not_found');

async function ignoreNotFound(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

export function createLivekit({ livekit, storage, maxParticipants }: Pick<Config, 'livekit' | 'storage' | 'maxParticipants'>): LivekitGateway {
  const { apiUrl, apiKey, apiSecret } = livekit;
  const rooms = new RoomServiceClient(apiUrl, apiKey, apiSecret);
  const egress = new EgressClient(apiUrl, apiKey, apiSecret);
  const webhooks = new WebhookReceiver(apiKey, apiSecret);

  return {
    createToken({ room, identity, name, role }) {
      const token = new AccessToken(apiKey, apiSecret, { identity, name, ttl: '10m', attributes: { role } });
      // Chat goes through our API, so clients never need to publish data themselves.
      token.addGrant({
        room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false,
      });
      return token.toJwt();
    },

    async ensureRoom(room) {
      await rooms.createRoom({ name: room, emptyTimeout: 600, maxParticipants });
    },

    closeRoom: (room) => ignoreNotFound(rooms.deleteRoom(room)),
    removeParticipant: (room, identity) => ignoreNotFound(rooms.removeParticipant(room, identity)),

    async listParticipants(room) {
      try {
        return (await rooms.listParticipants(room)).map((p) => p.identity);
      } catch (error) {
        if (isNotFound(error)) return [];
        throw error;
      }
    },

    async muteMicrophone(room, identity) {
      const participant = (await rooms.listParticipants(room)).find((p) => p.identity === identity);
      // TrackSource.MICROPHONE = 2
      for (const track of participant?.tracks.filter((t) => Number(t.source) === 2) ?? []) {
        await rooms.mutePublishedTrack(room, identity, track.sid, true);
      }
    },

    async broadcast(room, topic, payload) {
      const data = new TextEncoder().encode(JSON.stringify(payload));
      await rooms.sendData(room, data, DataPacket_Kind.RELIABLE, { topic });
    },

    async startRecording(room, fileKey) {
      if (!storage) throw new Error('Recording storage is not configured');
      const file = new EncodedFileOutput({
        fileType: EncodedFileType.MP4,
        filepath: storage.kind === 'local' ? `${storage.egressDir}/${fileKey}` : fileKey,
        disableManifest: true,
        ...(storage.kind === 's3' && {
          output: {
            case: 's3' as const,
            value: new S3Upload({
              accessKey: storage.accessKeyId, secret: storage.secretAccessKey, bucket: storage.bucket,
              region: storage.region, endpoint: storage.endpoint ?? '', forcePathStyle: Boolean(storage.endpoint),
            }),
          },
        }),
      });
      // LiveKit is moving to `startEgress`; this call still works on older self-hosted servers too.
      return toState(await egress.startRoomCompositeEgress(room, { file }, { layout: 'grid' }));
    },

    async stopRecording(egressId) {
      await egress.stopEgress(egressId);
    },

    async getRecording(egressId) {
      const [info] = await egress.listEgress({ egressId });
      return info ? toState(info) : null;
    },

    async readWebhook(body, authorization) {
      const event = await webhooks.receive(body, authorization);
      const at = event.createdAt ? new Date(Number(event.createdAt) * 1000) : new Date();
      const room = event.room?.name ?? '';
      switch (event.event) {
        case 'participant_joined':
        case 'participant_left':
          return {
            type: event.event === 'participant_joined' ? 'joined' : 'left',
            room, identity: event.participant?.identity ?? '', at,
          };
        case 'room_started':
        case 'room_finished':
          return { type: event.event, room, at };
        case 'egress_started':
        case 'egress_updated':
        case 'egress_ended':
          return event.egressInfo ? { type: 'recording', state: toState(event.egressInfo) } : { type: 'ignored' };
        default:
          return { type: 'ignored' };
      }
    },
  };
}
