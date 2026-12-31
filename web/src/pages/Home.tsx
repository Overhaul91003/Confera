import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorText, type MeetingSummary } from '../api';
import { Discs } from '../Discs';
import { formatDay, formatTime, readCode } from '../format';
import { useSession } from '../session';
import { Alert, CopyLink, Page, useTitle } from '../ui';

export function Home() {
  const { user } = useSession();
  useTitle();
  if (user === undefined) return <Page><p className="muted">Loading…</p></Page>;
  return user ? <Page><Dashboard /></Page> : <Page tone="petal"><Landing /></Page>;
}

const CODE_LENGTH = 'kdm-4tqz-9xw'.length;

function JoinForm({ onType }: { onType?: (code: string) => void }) {
  const navigate = useNavigate();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = readCode(String(new FormData(event.currentTarget).get('code') ?? ''));
    if (code) navigate(`/m/${encodeURIComponent(code)}`);
  }
  return (
    <form className="join-form" onSubmit={submit}>
      <label htmlFor="code">Meeting code or link</label>
      <div className="row">
        <input id="code" name="code" className="code" placeholder="kdm-4tqz-9xw" autoComplete="off" autoCapitalize="none" spellCheck={false} required
          onChange={(e) => onType?.(readCode(e.target.value))} />
        <button className="button">Join</button>
      </div>
    </form>
  );
}

function Landing() {
  const [code, setCode] = useState('');
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>Come on in.</h1>
        <p className="lead">Got a meeting code? Type it here and you’re a name away from the call.</p>
        <JoinForm onType={setCode} />
        <p>Hosting? <Link to="/signup">Create an account</Link> and send your own link.</p>
      </div>
      {/* Every character typed brings the two closer. */}
      <Discs closeness={code.length / CODE_LENGTH} labels={['You', 'Them']} />
    </section>
  );
}

function ConfirmEmail({ email }: { email: string }) {
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    api.config().then((config) => setAvailable(config.email), () => {});
  }, []);
  if (!available) return null;
  const resend = () => api.resendVerification().then(() => setStatus('Sent. Check your inbox.'), (e) => setStatus(errorText(e)));
  return (
    <p className="info" role="status">
      Confirm {email} using the link we emailed you. {status || <button className="link" onClick={resend}>Send it again</button>}
    </p>
  );
}

function Dashboard() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [meetings, setMeetings] = useState<MeetingSummary[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.meetings().then((result) => setMeetings(result.meetings), (e) => setError(errorText(e)));
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { code } = await api.createMeeting(String(new FormData(event.currentTarget).get('title') ?? ''));
      navigate(`/m/${code}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <>
      {user && !user.emailVerified && <ConfirmEmail email={user.email} />}
      <div className="start">
        <form className="start-new" onSubmit={create}>
          <label htmlFor="title">Start a meeting</label>
          <div className="row">
            <input id="title" name="title" placeholder="Title (optional)" maxLength={80} />
            <button className="button" disabled={busy}>{busy ? 'Starting…' : 'New meeting'}</button>
          </div>
        </form>
        <JoinForm />
      </div>
      {error && <Alert>{error}</Alert>}
      <h1 className="section-title">My meetings</h1>
      {meetings?.length === 0 && <p className="muted">Meetings you host or join while signed in will be listed here.</p>}
      <ul className="list meetings">
        {meetings?.map((meeting) => (
          <li key={meeting.code} className={meeting.endedAt ? 'ended' : undefined}>
            <time dateTime={meeting.createdAt}><b>{formatDay(meeting.createdAt)}</b>{formatTime(meeting.createdAt)}</time>
            <div className="grow">
              <strong>{meeting.title}</strong>
              {meeting.endedAt ? <span className="muted">Ended</span>
                : meeting.activeCount > 0 ? <span className="live">{meeting.activeCount} in the call</span>
                  : <span className="muted">{meeting.isHost ? 'Nobody’s in yet' : 'You joined as a guest'}</span>}
            </div>
            <div className="row">
              {!meeting.endedAt && <CopyLink code={meeting.code} />}
              {meeting.isHost && <Link className="button quiet small" to={`/meetings/${meeting.code}`}>Details</Link>}
              {!meeting.endedAt && <Link className="button small" to={`/m/${meeting.code}`}>Join</Link>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
