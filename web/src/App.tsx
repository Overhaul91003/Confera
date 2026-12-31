import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { AuthPage } from './pages/AuthPage';
import { Home } from './pages/Home';
import { MeetingDetails } from './pages/MeetingDetails';
import { ForgotPassword, ResetPassword, VerifyEmail } from './pages/Recovery';
import { Scene } from './ui';

// The call itself pulls in the LiveKit libraries, so only load them when needed.
const MeetingPage = lazy(() => import('./pages/MeetingPage'));

export function App() {
  return (
    <Suspense fallback={<p className="loading">Loading…</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<AuthPage key="login" mode="login" />} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="/verify" element={<VerifyEmail />} />
        <Route path="/meetings/:code" element={<MeetingDetails />} />
        <Route path="/m/:code" element={<MeetingPage />} />
        <Route path="*" element={<Scene closeness={0}><h1>Page not found</h1><p><Link to="/">Go to the home page</Link></p></Scene>} />
      </Routes>
    </Suspense>
  );
}
