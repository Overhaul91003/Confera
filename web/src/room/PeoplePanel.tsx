import { useState } from 'react';
import { ConnectionQualityIndicator } from '@livekit/components-react';
import type { Participant } from 'livekit-client';
import { Mic, MicOff, UserMinus, Video, VideoOff } from 'lucide-react';
import { api, type JoinRequests } from '../api';
import { ConfirmDialog, CopyLink } from '../ui';

interface Props {
  people: Participant[];
  code: string;
  isHost: boolean;
  requests: JoinRequests;
  run: (action: Promise<unknown>) => void;
}

export function PeoplePanel({ people, code, isHost, requests, run }: Props) {
  const [removing, setRemoving] = useState<Participant | null>(null);
  return (
    <>
      {requests.waiting.length > 0 && (
        <ul className="people waiting" aria-label="Waiting to join">
          {requests.waiting.map((request) => (
            <li key={request.id}>
              <span className="grow">{request.name}</span>
              <button className="button quiet small" onClick={() => run(api.decide(code, request.id, false))}>Decline</button>
              <button className="button small" onClick={() => run(api.decide(code, request.id, true))}>Let in</button>
            </li>
          ))}
        </ul>
      )}
      <ul className="people">
        {people.map((person) => {
          const name = person.name || 'Guest';
          const canManage = isHost && !person.isLocal;
          return (
            <li key={person.identity}>
              <span className="grow">
                {name}{person.isLocal && ' (you)'}
                {person.attributes.role === 'host' && <span className="tag">Host</span>}
              </span>
              <ConnectionQualityIndicator participant={person} />
              {person.isCameraEnabled ? <Video size={18} aria-label="Camera on" /> : <VideoOff size={18} aria-label="Camera off" />}
              {canManage && person.isMicrophoneEnabled ? (
                <button className="icon-button" aria-label={`Mute ${name}`} title={`Mute ${name}`} onClick={() => run(api.mute(code, person.identity))}>
                  <Mic size={18} aria-hidden />
                </button>
              ) : person.isMicrophoneEnabled ? <Mic size={18} aria-label="Microphone on" /> : <MicOff size={18} aria-label="Microphone off" />}
              {canManage && (
                <button className="icon-button" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={() => setRemoving(person)}>
                  <UserMinus size={18} aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="panel-foot stack">
        {isHost && (
          <label className="check">
            <input type="checkbox" checked={requests.approval} onChange={(e) => run(api.setApproval(code, e.target.checked))} />
            Ask me before guests join
          </label>
        )}
        <CopyLink code={code} className="button quiet" /></div>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name || 'this guest'}?`}
          body="They’ll leave the call now. From then on, you’ll be asked before any guest joins, so they can’t come back unless you let them."
          action="Remove"
          onConfirm={() => run(api.remove(code, removing.identity))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
