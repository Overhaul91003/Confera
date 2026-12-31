import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorText } from '../api';
import { useSession } from '../session';
import { Alert, Scene, useTitle } from '../ui';

const secretFromLink = () => window.location.hash.slice(1);

export function ForgotPassword() {
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('Reset password');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') ?? '');
    setBusy(true);
    setError('');
    try {
      await api.forgotPassword(email);
      setSentTo(email);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <Scene closeness={0.5}>
        <div className="stack">
          <h1>Check your email</h1>
          <p>If {sentTo} has an account, we’ve sent a link to choose a new password. It works for one hour.</p>
          <Link to="/login">Back to sign in</Link>
        </div>
      </Scene>
    );
  }
  return (
    <Scene closeness={0.5}>
      <form className="stack" onSubmit={submit}>
        <h1>Reset your password</h1>
        <p>Enter your email and we’ll send you a link to choose a new one.</p>
        {error && <Alert>{error}</Alert>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <button className="button" disabled={busy}>{busy ? 'Sending…' : 'Send link'}</button>
        <Link to="/login">Back to sign in</Link>
      </form>
    </Scene>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [secret] = useState(secretFromLink);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('Choose a new password');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.resetPassword(secret, String(new FormData(event.currentTarget).get('password') ?? ''));
      setUser((await api.me()).user);
      navigate('/', { replace: true });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Scene closeness={0.5}>
      <form className="stack" onSubmit={submit}>
        <h1>Choose a new password</h1>
        {error && <Alert>{error} <Link to="/forgot">Get a new link</Link></Alert>}
        <label>
          New password
          <input name="password" type="password" autoComplete="new-password" required minLength={10} aria-describedby="reset-hint" />
          <small id="reset-hint" className="muted">At least 10 characters. You’ll be signed out on other devices.</small>
        </label>
        <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </Scene>
  );
}

export function VerifyEmail() {
  const { setUser } = useSession();
  const [state, setState] = useState<'working' | 'done' | string>('working');
  const started = useRef(false);
  useTitle('Confirm email');

  useEffect(() => {
    // The link works once, so it must not be sent twice.
    if (started.current) return;
    started.current = true;
    api.verifyEmail(secretFromLink()).then(
      async () => {
        setState('done');
        setUser((await api.me()).user);
      },
    ).catch((e) => setState((current) => (current === 'done' ? current : errorText(e))));
  }, [setUser]);

  return (
    <Scene closeness={0.5}>
      <div className="stack">
        <h1>{state === 'working' ? 'Confirming your email…' : state === 'done' ? 'Email confirmed' : 'That didn’t work'}</h1>
        {state !== 'working' && state !== 'done' && <Alert>{state}</Alert>}
        <Link to="/">Go to home page</Link>
      </div>
    </Scene>
  );
}
