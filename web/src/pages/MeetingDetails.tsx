import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { api, errorText, type MeetingHistory } from '../api';
import { formatDate, formatDuration, formatSize, formatTime } from '../format';
import { useSession } from '../session';
import { Alert, CopyLink, Page, useTitle } from '../ui';

const STATUS_TEXT = {
  starting: 'Starting', active: 'Recording now', stopping: 'Processing', ready: 'Ready', failed: 'Failed',
} as const;

/** Where each person's time falls within the whole meeting, as percentages. */
function timeline(people: MeetingHistory['attendance']) {
  const spans = people.map((p) => [Date.parse(p.joinedAt), p.leftAt ? Date.parse(p.leftAt) : Date.now()] as const);
  const start = Math.min(...spans.map(([from]) => from));
  const length = Math.max(1, Math.max(...spans.map(([, to]) => to)) - start);
  return spans.map(([from, to]) => ({ left: `${((from - start) / length) * 100}%`, width: `${Math.max(1.5, ((to - from) / length) * 100)}%` }));
}

export function MeetingDetails() {
  const { code = '' } = useParams();
  const { user } = useSession();
  const [history, setHistory] = useState<MeetingHistory>();
  const [error, setError] = useState('');
  useTitle(history?.title);

  useEffect(() => {
    if (user) api.history(code).then(setHistory, (e) => setError(errorText(e)));
  }, [code, user]);

  if (user === null) return <Navigate to={`/login?next=/meetings/${encodeURIComponent(code)}`} replace />;
  if (!history) return <Page>{error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>}</Page>;

  const bars = timeline(history.attendance);

  return (
    <Page>
      <p><Link to="/">My meetings</Link></p>
      <h1>{history.title}</h1>
      <p className="muted">
        Created {formatDate(history.createdAt)}{history.endedAt && `, ended ${formatDate(history.endedAt)}`}
      </p>
      {!history.endedAt && <div className="row"><Link className="button" to={`/m/${code}`}>Join</Link><CopyLink code={code} className="button quiet" /></div>}

      <h2 className="section-title">Attendance</h2>
      {history.attendance.length === 0 ? <p className="muted">Nobody has joined yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Joined</th><th>Left</th><th>Time in call</th><th className="bar-head"><span className="sr-only">Timeline</span></th></tr></thead>
            <tbody>
              {history.attendance.map((person, index) => (
                <tr key={person.id}>
                  <td>{person.name}{person.role === 'host' && <span className="tag">Host</span>}</td>
                  <td>{formatTime(person.joinedAt)}</td>
                  <td>{person.leftAt ? formatTime(person.leftAt) : 'In the call'}</td>
                  <td>{person.leftAt ? formatDuration(Date.parse(person.leftAt) - Date.parse(person.joinedAt)) : '–'}</td>
                  <td className="bar-cell"><span className="bar" data-role={person.role} style={bars[index]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="section-title">Recordings</h2>
      {history.recordings.length === 0 && <p className="muted">This meeting has no recordings.</p>}
      <ul className="list">
        {history.recordings.map((recording) => (
          <li key={recording.id}>
            <div className="grow">
              <strong>{formatDate(recording.createdAt)}</strong>
              <span className="muted">
                {[STATUS_TEXT[recording.status], recording.durationMs !== null && formatDuration(recording.durationMs),
                  recording.sizeBytes !== null && formatSize(recording.sizeBytes)].filter(Boolean).join(', ')}
              </span>
            </div>
            {recording.status === 'ready' && (
              <a className="button quiet small" href={api.recordingUrl(code, recording.id)}><Download size={16} aria-hidden />Download</a>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
