import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { api, errorText } from '../api';
import { useSession } from '../session';
import { Alert, Scene, useTitle } from '../ui';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const { user, setUser } = useSession();
  const [params] = useSearchParams();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle(signup ? 'Create account' : 'Sign in');

  const next = params.get('next') ?? '/';
  // Only follow paths inside this site.
  if (user) return <Navigate to={/^\/(?![/\\])/.test(next) ? next : '/'} replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '');
    setBusy(true);
    setError('');
    try {
      const credentials = { email: field('email'), password: field('password') };
      const result = signup ? await api.signup({ ...credentials, name: field('name') }) : await api.login(credentials);
      setUser(result.user);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Scene closeness={signup ? 0.35 : 0.8}>
      <form className="stack" onSubmit={submit}>
        <h1>{signup ? 'Create your account' : 'Sign in'}</h1>
        {error && <Alert>{error}</Alert>}
        {signup && <label>Name<input name="name" autoComplete="name" required maxLength={60} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>
          Password
          <input name="password" type="password" required minLength={signup ? 10 : undefined}
            autoComplete={signup ? 'new-password' : 'current-password'} aria-describedby={signup ? 'password-hint' : undefined} />
          {signup && <small id="password-hint" className="muted">At least 10 characters</small>}
        </label>
        <button className="button" disabled={busy}>{busy ? 'One moment…' : signup ? 'Create account' : 'Sign in'}</button>
        {!signup && <Link to="/forgot">Forgot your password?</Link>}
        <p className="muted">
          {signup ? 'Already have an account? ' : 'New to Confera? '}
          <Link to={{ pathname: signup ? '/login' : '/signup', search: params.toString() }}>{signup ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </form>
    </Scene>
  );
}
