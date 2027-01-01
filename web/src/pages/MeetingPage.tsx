import { useEffect, useEffectEvent, useState } from 'react';
import { PreJoin, type LocalUserChoices } from '@livekit/components-react';
import { DisconnectReason } from 'livekit-client';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, errorText, type JoinResult, type MeetingInfo } from '../api';
import { MeetingRoom } from '../room/MeetingRoom';
import { useCallGuard } from '../room/useCallGuard';
import { useSession } from '../session';
import { Alert, Page, Scene, useTitle } from '../ui';

type Stage =
  | { name: 'lobby' }
  | { name: 'waiting'; choices: LocalUserChoices; requestKey: string }
  | { name: 'call'; join: JoinResult; choices: LocalUserChoices }
  | { name: 'left'; heading: string; canRejoin: boolean };

function describeExit(reason?: DisconnectReason): Stage {
  switch (reason) {
    case DisconnectReason.PARTICIPANT_REMOVED:
      return { name: 'left', heading: 'The host removed you from this meeting', canRejoin: false };
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return { name: 'left', heading: 'The host ended this meeting', canRejoin: false };
    case DisconnectReason.CLIENT_INITIATED:
      return { name: 'left', heading: 'You left the meeting', canRejoin: true };
    default:
      return { name: 'left', heading: 'You were disconnected', canRejoin: true };
  }
}

export default function MeetingPage() {
  const { code = '' } = useParams();
  const { user } = useSession();
  const [meeting, setMeeting] = useState<MeetingInfo>();
  const [stage, setStage] = useState<Stage>({ name: 'lobby' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sameRoom, setSameRoom] = useState(false);
  useTitle(meeting?.title);
  const guard = useCallGuard(stage.name === 'call');
  const enterCall = useEffectEvent((join: JoinResult, choices: LocalUserChoices) => {
    guard.enter();
    setStage({ name: 'call', join, choices });
  });

  useEffect(() => {
    api.meeting(code).then(setMeeting, (e) => setError(errorText(e)));
  }, [code]);

  const waiting = stage.name === 'waiting' ? stage : null;
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const { choices, requestKey } = waiting;
    async function ask() {
      try {
        const result = await api.join(code, choices.username, requestKey);
        if (!current) return;
        if (!('waiting' in result)) return enterCall(result, choices);
        if (result.requestKey !== requestKey) return setStage({ name: 'waiting', choices, requestKey: result.requestKey });
      } catch (e) {
        if (!current) return;
        // Declined or ended is final; anything else is worth another try.
        if (e instanceof ApiError && (e.status === 403 || e.status === 410)) {
          return setStage({ name: 'left', heading: e.message, canRejoin: false });
        }
      }
      timer = setTimeout(ask, 3000);
    }
    timer = setTimeout(ask, 3000);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [code, waiting]);

  async function join(picked: LocalUserChoices) {
    if (busy) return;
    const choices = sameRoom ? { ...picked, audioEnabled: false } : picked;
    setBusy(true);
    setError('');
    try {
      const result = await api.join(code, choices.username);
      if ('waiting' in result) {
        setStage({ name: 'waiting', choices, requestKey: result.requestKey });
      } else {
        guard.enter();
        setStage({ name: 'call', join: result, choices });
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (stage.name === 'call') {
    return (
      <MeetingRoom code={code} join={stage.join} choices={stage.choices} startSilent={sameRoom} askToLeave={guard.asking} onStay={guard.stay}
        onLeave={(reason) => { guard.exit(); setStage(describeExit(reason)); }} />
    );
  }

  if (stage.name === 'waiting') {
    return (
      <Scene closeness={0.25} waiting>
        <div className="stack" role="status">
          <h1>Waiting for the host</h1>
          <p>You’ll join {meeting?.title ?? 'the meeting'} as soon as the host lets you in. Keep this page open.</p>
          <div className="row"><button className="button quiet" onClick={() => setStage({ name: 'lobby' })}>Cancel</button></div>
        </div>
      </Scene>
    );
  }

  if (stage.name === 'left') {
    return (
      <Scene closeness={0}>
        <div className="stack">
          <h1>{stage.heading}</h1>
          <div className="row">
            {stage.canRejoin && <button className="button" onClick={() => setStage({ name: 'lobby' })}>Rejoin</button>}
            <Link className="button quiet" to="/">Go to home page</Link>
          </div>
        </div>
      </Scene>
    );
  }

  if (!meeting || user === undefined) {
    return <Page>{error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>}</Page>;
  }
  if (meeting.endedAt) {
    return <Scene closeness={0}><h1>{meeting.title}</h1><p>This meeting has ended.</p><p><Link to="/">Go to home page</Link></p></Scene>;
  }

  return (
    <Page tone="night">
      <div className="lobby" data-lk-theme="default">
        <h1>{meeting.title}</h1>
        <p>{meeting.isHost ? 'You’re the host.' : 'Check your camera and microphone, then join.'}</p>
        {error && <Alert>{error}</Alert>}
        <label className="check">
          <input type="checkbox" checked={sameRoom} onChange={(e) => setSameRoom(e.target.checked)} />
          <span>Another device in this room is in the call <small>Joins with your microphone and the meeting sound off, so the two don’t echo.</small></span>
        </label>
        <PreJoin
          defaults={{ username: user?.name ?? '', videoEnabled: true, audioEnabled: true }}
          persistUserChoices={false}
          joinLabel={busy ? 'Joining…' : 'Join meeting'}
          userLabel="Your name"
          onSubmit={join}
          onError={() => setError('We can’t use your camera or microphone. Check your browser’s permissions, or join without them.')}
        />
      </div>
    </Page>
  );
}
