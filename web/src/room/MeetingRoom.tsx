import { useCallback, useEffect, useState } from 'react';
import {
  CarouselLayout, ConnectionStateToast, FocusLayout, FocusLayoutContainer, GridLayout, LayoutContextProvider, LiveKitRoom,
  ParticipantTile, RoomAudioRenderer, StartAudio, TrackToggle, isTrackReference, useCreateLayoutContext, useIsRecording,
  useParticipants, usePinnedTracks, useRoomContext, useTracks, type LocalUserChoices,
} from '@livekit/components-react';
import { Track, type DisconnectReason } from 'livekit-client';
import { Circle, Image as ImageIcon, MessageSquare, PhoneOff, Settings, Square, Users, Volume2, VolumeX, X } from 'lucide-react';
import { api, errorText, type JoinResult } from '../api';
import { ConfirmDialog, MeetingCode } from '../ui';
import { BackgroundPanel } from './BackgroundPanel';
import { ChatPanel } from './ChatPanel';
import { PeoplePanel } from './PeoplePanel';
import { SettingsPanel } from './SettingsPanel';
import { useBackgroundEffect } from './useBackgroundEffect';
import { useJoinRequests } from './useJoinRequests';
import { useRoomChat } from './useRoomChat';

interface RoomProps {
  code: string;
  join: JoinResult;
  choices: LocalUserChoices;
  /** Join without playing the meeting, for a second device in the same room. */
  startSilent: boolean;
  /** The person pressed Back, so check whether they meant to leave. */
  askToLeave: boolean;
  onStay: () => void;
  onLeave: (reason?: DisconnectReason) => void;
}

// LiveKit would hang up as soon as the browser asks "Leave site?", even if the answer is no. We hang up on pagehide instead.
const ROOM_OPTIONS = { adaptiveStream: true, dynacast: true, disconnectOnPageLeave: false };

export function MeetingRoom({ code, join, choices, startSilent, askToLeave, onStay, onLeave }: RoomProps) {
  const [notice, setNotice] = useState('');
  const [soundOn, setSoundOn] = useState(!startSilent);
  return (
    <LiveKitRoom
      className="room"
      data-lk-theme="default"
      serverUrl={join.serverUrl}
      token={join.token}
      audio={choices.audioEnabled && { deviceId: choices.audioDeviceId }}
      video={choices.videoEnabled && { deviceId: choices.videoDeviceId }}
      options={ROOM_OPTIONS}
      onDisconnected={onLeave}
      onError={(error) => { console.error(error); setNotice('There was a problem with the call. Check your connection.'); }}
      onMediaDeviceFailure={() => setNotice('We can’t use your camera or microphone. Check your browser’s permissions.')}
    >
      <Stage code={code} join={join} notice={notice} setNotice={setNotice} soundOn={soundOn} setSoundOn={setSoundOn} />
      {askToLeave && <LeaveDialog isHost={join.role === 'host'} onStay={onStay} />}
      {/* Muting asks the server to stop sending sound; zero volume makes it instant. */}
      <RoomAudioRenderer muted={!soundOn} volume={soundOn ? 1 : 0} />
      <ConnectionStateToast />
    </LiveKitRoom>
  );
}

function LeaveDialog({ isHost, onStay }: { isHost: boolean; onStay: () => void }) {
  const room = useRoomContext();
  return (
    <ConfirmDialog title="Leave the meeting?" cancel="Stay" action="Leave meeting" onClose={onStay} onConfirm={() => void room.disconnect()}
      body={isHost ? 'The others can carry on without you. To close it for everyone, stay and choose End for all.' : 'You can rejoin with the same link.'} />
  );
}

function Videos() {
  const layout = useCreateLayoutContext();
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false },
  );
  const pinned = usePinnedTracks(layout)[0];
  const focused = pinned ?? tracks.find((track) => isTrackReference(track) && track.source === Track.Source.ScreenShare);
  const others = tracks.filter((track) =>
    track.source !== focused?.source || track.participant.identity !== focused.participant.identity);
  return (
    <LayoutContextProvider value={layout}>
      <div className="videos">
        {focused ? (
          <FocusLayoutContainer>
            {others.length > 0 ? <CarouselLayout tracks={others}><ParticipantTile /></CarouselLayout> : <span />}
            <FocusLayout trackRef={focused} />
          </FocusLayoutContainer>
        ) : <GridLayout tracks={tracks}><ParticipantTile /></GridLayout>}
      </div>
    </LayoutContextProvider>
  );
}

function RecordButton({ code, run }: { code: string; run: (action: Promise<unknown>) => Promise<boolean> }) {
  const recording = useIsRecording();
  const [waitingFor, setWaitingFor] = useState<boolean | null>(null);
  const pending = waitingFor !== null && waitingFor !== recording;

  // The recorder takes a few seconds to join; stop waiting if it never does.
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setWaitingFor(null), 30_000);
    return () => clearTimeout(timer);
  }, [pending]);

  async function toggle() {
    setWaitingFor(!recording);
    if (!(await run(recording ? api.stopRecording(code) : api.startRecording(code)))) setWaitingFor(null);
  }
  const label = pending ? (recording ? 'Stopping…' : 'Starting…') : recording ? 'Stop recording' : 'Record';
  return (
    <button className="control" onClick={toggle} disabled={pending} aria-label={label} title={label}>
      {recording ? <Square size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
      <span className="hide-small">{label}</span>
    </button>
  );
}

type Panel = 'chat' | 'people' | 'background' | 'settings';
const PANEL_TITLES: Record<Panel, string> = { chat: 'Chat', people: 'People', background: 'Background', settings: 'Settings' };

function Stage({ code, join, notice, setNotice, soundOn, setSoundOn }: {
  code: string; join: JoinResult; notice: string; setNotice: (text: string) => void;
  soundOn: boolean; setSoundOn: (on: boolean) => void;
}) {
  const room = useRoomContext();
  const recording = useIsRecording();
  const people = useParticipants();
  const chat = useRoomChat(code, join.key);
  const background = useBackgroundEffect(setNotice);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [seen, setSeen] = useState<number | null>(null);
  const [ending, setEnding] = useState(false);
  const [canRecord, setCanRecord] = useState(false);
  const isHost = join.role === 'host';
  const requests = useJoinRequests(code, isHost);
  const { refresh } = requests;
  const firstWaiting = requests.waiting[0];

  useEffect(() => {
    if (isHost) api.config().then((config) => setCanRecord(config.recording), () => {});
  }, [isHost]);

  useEffect(() => {
    const hangUp = () => void room.disconnect();
    window.addEventListener('pagehide', hangUp);
    return () => window.removeEventListener('pagehide', hangUp);
  }, [room]);

  const total = chat.messages.length;
  useEffect(() => {
    if (panel === 'chat') setSeen(total);
  }, [panel, total]);
  const unread = panel === 'chat' ? 0 : total - (seen ?? 0);

  const run = useCallback(async (action: Promise<unknown>) => {
    try {
      await action;
      return true;
    } catch (error) {
      setNotice(errorText(error));
      return false;
    }
  }, [setNotice]);
  const runAndRefresh = (action: Promise<unknown>) => void run(action).then(refresh);

  function toggleSound() {
    setSoundOn(!soundOn);
    // Two devices side by side howl unless one has both its sound and its microphone off.
    if (soundOn && room.localParticipant.isMicrophoneEnabled) {
      setNotice('Meeting sound is off. If another device in this room is in the call, turn this microphone off too.');
    }
  }

  const toggle = (name: Panel) => setPanel((current) => (current === name ? null : name));

  return (
    <>
      <header className="room-head">
        <h1>{join.title}</h1>
        <MeetingCode code={code} />
        {recording && <span className="recording" role="status"><span className="dot" aria-hidden />Recording</span>}
      </header>
      {notice && (
        <div className="notice" role="alert">{notice}
          <button className="icon-button" aria-label="Dismiss" onClick={() => setNotice('')}><X size={16} aria-hidden /></button>
        </div>
      )}
      {firstWaiting && panel !== 'people' && (
        <div className="notice" role="status">
          <span className="grow">{requests.waiting.length === 1 ? `${firstWaiting.name} wants to join` : `${requests.waiting.length} people want to join`}</span>
          {requests.waiting.length === 1
            ? <>
                <button className="button quiet small" onClick={() => runAndRefresh(api.decide(code, firstWaiting.id, false))}>Decline</button>
                <button className="button small" onClick={() => runAndRefresh(api.decide(code, firstWaiting.id, true))}>Let in</button>
              </>
            : <button className="button small" onClick={() => setPanel('people')}>Review</button>}
        </div>
      )}
      <div className="room-body">
        <Videos />
        {panel && (
          <aside className="panel" aria-label={PANEL_TITLES[panel]}>
            <div className="panel-head">
              <h2>{PANEL_TITLES[panel]}</h2>
              <button className="icon-button" aria-label="Close panel" onClick={() => setPanel(null)}><X size={18} aria-hidden /></button>
            </div>
            {panel === 'chat' && <ChatPanel messages={chat.messages} send={chat.send} loadFailed={chat.loadFailed} myId={join.identity} />}
            {panel === 'people' && <PeoplePanel people={people} code={code} isHost={isHost} requests={requests} run={runAndRefresh} />}
            {panel === 'background' && (
              <BackgroundPanel effect={background.effect} supported={background.supported} cameraOn={background.cameraOn}
                busy={background.busy} onEffect={background.choose} />
            )}
            {panel === 'settings' && <SettingsPanel />}
          </aside>
        )}
      </div>
      <StartAudio label="Click to hear the meeting" className="button start-audio" />
      <footer className="controls">
        <TrackToggle source={Track.Source.Microphone} className="control" aria-label="Microphone" title="Microphone" />
        <button className="control" data-lk-enabled={soundOn} aria-pressed={soundOn} aria-label="Meeting sound" title={soundOn ? 'Turn meeting sound off' : 'Turn meeting sound on'} onClick={toggleSound}>
          {soundOn ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
        </button>
        <TrackToggle source={Track.Source.Camera} className="control" aria-label="Camera" title="Camera" />
        {'getDisplayMedia' in (navigator.mediaDevices ?? {}) && (
          <TrackToggle source={Track.Source.ScreenShare} className="control" aria-label="Share screen" title="Share screen"
            captureOptions={{ audio: true, selfBrowserSurface: 'include' }} />
        )}
        <button className="control" aria-expanded={panel === 'background'} aria-label="Background" title="Blur or change your background" onClick={() => toggle('background')}>
          <ImageIcon size={18} aria-hidden />
        </button>
        {isHost && canRecord && <RecordButton code={code} run={run} />}
        <button className="control" aria-expanded={panel === 'people'} aria-label={`People, ${people.length}`} title="People" onClick={() => toggle('people')}>
          <Users size={18} aria-hidden /><span>{people.length}</span>
        </button>
        <button className="control" aria-expanded={panel === 'chat'} aria-label={unread ? `Chat, ${unread} unread` : 'Chat'} title="Chat" onClick={() => toggle('chat')}>
          <MessageSquare size={18} aria-hidden />{unread > 0 && <span className="badge">{unread}</span>}
        </button>
        <button className="control" aria-expanded={panel === 'settings'} aria-label="Settings" title="Settings" onClick={() => toggle('settings')}>
          <Settings size={18} aria-hidden />
        </button>
        <button className="control leave" aria-label="Leave" onClick={() => void room.disconnect()}><PhoneOff size={18} aria-hidden /><span className="hide-small">Leave</span></button>
        {isHost && <button className="control end-all" onClick={() => setEnding(true)}>End<span className="hide-small">for all</span></button>}
      </footer>
      {ending && (
        <ConfirmDialog title="End this meeting for everyone?" body="Everyone will be disconnected and the link will stop working."
          action="End meeting" onConfirm={() => void run(api.end(code))} onClose={() => setEnding(false)} />
      )}
    </>
  );
}
