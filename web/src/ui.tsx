import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Link as LinkIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, errorText } from './api';
import { Discs } from './Discs';
import { useSession } from './session';

export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · Confera` : 'Confera';
  }, [title]);
}

/** Each tone is a full field of colour: blush for reading, petal for arriving, night for calls. */
export function Page({ children, tone = 'blush' }: { children: ReactNode; tone?: 'blush' | 'petal' | 'night' }) {
  const { user, setUser } = useSession();
  const [error, setError] = useState('');
  const signOut = () => api.logout().then(() => setUser(null), (e) => setError(errorText(e)));
  return (
    <div className="site" data-tone={tone}>
      <header className="topbar">
        <Link to="/" className="brand"><img src="/favicon.svg" alt="" width="40" height="32" />Confera</Link>
        <nav>
          {user && <><span className="muted hide-small">{user.name}</span><button className="link" onClick={signOut}>Sign out</button></>}
          {user === null && <><Link to="/login">Sign in</Link><Link to="/signup" className="button small">Create account</Link></>}
        </nav>
      </header>
      <main className="page">
        {error && <Alert>{error}</Alert>}
        {children}
      </main>
    </div>
  );
}

/** A screen with one message: signing in, waiting, leaving. */
export function Scene({ children, closeness, waiting }: { children: ReactNode; closeness: number; waiting?: boolean }) {
  return (
    <Page tone="petal">
      <div className="scene">
        <div className="scene-body stack">{children}</div>
        <Discs closeness={closeness} waiting={waiting} />
      </div>
    </Page>
  );
}

export const Alert = ({ children }: { children: ReactNode }) => <p className="alert" role="alert">{children}</p>;

export function CopyLink({ code, className = 'button quiet small' }: { code: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const link = `${window.location.origin}/m/${code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
      setTimeout(() => setState('idle'), 2000);
    } catch {
      setState('manual');
    }
  }
  if (state === 'manual') {
    return <input className="copy-manual" readOnly value={link} aria-label="Meeting link" autoFocus onFocus={(e) => e.target.select()} />;
  }
  return (
    <button type="button" className={className} onClick={copy}>
      {state === 'copied' ? <Check size={16} aria-hidden /> : <LinkIcon size={16} aria-hidden />}
      <span aria-live="polite">{state === 'copied' ? 'Copied' : 'Copy link'}</span>
    </button>
  );
}

/** The code people can type on the home page; clicking copies it. */
export function MeetingCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The code is on screen, so it can still be read out or selected.
    }
  }
  return (
    <button type="button" className="meeting-code" onClick={copy} aria-label={`Copy meeting code ${code}`} title="Copy meeting code">
      <span className="hide-small">Code</span><b className="code">{code}</b>
      {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      <span className="sr-only" role="status">{copied ? 'Copied' : ''}</span>
    </button>
  );
}

export function ConfirmDialog({ title, body, action, cancel = 'Cancel', onConfirm, onClose }: {
  title: string; body: string; action: string; cancel?: string; onConfirm: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog" onCancel={onClose} aria-labelledby="dialog-title">
      <h2 id="dialog-title">{title}</h2>
      <p>{body}</p>
      <div className="row end">
        <button className="button quiet" onClick={onClose}>{cancel}</button>
        <button className="button danger" onClick={() => { onClose(); onConfirm(); }}>{action}</button>
      </div>
    </dialog>
  );
}
