import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, useLocation, useNavigate } from 'react-router-dom';

/**
 * Stops the Back button from ending a call by accident. Entering a call adds a history entry, so Back stays inside
 * the app and we can ask first, even for someone who opened the meeting link directly.
 */
export function useCallGuard(inCall: boolean) {
  const navigate = useNavigate();
  const location = useLocation();
  const active = useRef(false);
  const blocker = useBlocker(useCallback(({ historyAction }) => active.current && historyAction === 'POP', []));

  // Covers closing or refreshing the tab, where only the browser's own question is allowed.
  useEffect(() => {
    if (!inCall) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [inCall]);

  return {
    asking: blocker.state === 'blocked',
    stay: () => blocker.reset?.(),
    enter() {
      if (active.current) return;
      // After a refresh the extra entry is already there.
      if (!location.state?.call) navigate(location.pathname, { state: { call: true } });
      active.current = true;
    },
    exit() {
      if (!active.current) return;
      active.current = false;
      blocker.reset?.();
      navigate(-1);
    },
  };
}
