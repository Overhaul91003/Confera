import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SendHorizontal } from 'lucide-react';
import { errorText, type ChatMessage } from '../api';
import { formatTime } from '../format';
import { Alert } from '../ui';

interface Props {
  messages: ChatMessage[];
  myId: string;
  loadFailed: boolean;
  send: (body: string) => Promise<void>;
}

export function ChatPanel({ messages, myId, loadFailed, send }: Props) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLLIElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await send(draft);
      setDraft('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ul className="messages" aria-live="polite">
        {messages.length === 0 && !loadFailed && <li className="muted">No messages yet. Everyone in the meeting can see what you send.</li>}
        {messages.map((message) => (
          <li key={message.id} className={message.senderId === myId ? 'message mine' : 'message'}>
            <span className="message-meta"><b>{message.senderId === myId ? 'You' : message.senderName}</b> <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time></span>
            <p>{message.body}</p>
          </li>
        ))}
        <li ref={end} aria-hidden />
      </ul>
      {loadFailed && <Alert>Earlier messages couldn’t be loaded.</Alert>}
      {error && <Alert>{error}</Alert>}
      <form className="composer" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} aria-label="Message" placeholder="Message everyone" autoComplete="off" />
        <button className="icon-button accent" aria-label="Send" disabled={busy || !draft.trim()}><SendHorizontal size={18} aria-hidden /></button>
      </form>
    </>
  );
}
