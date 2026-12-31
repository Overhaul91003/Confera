import { useCallback, useEffect, useState } from 'react';
import { api, type JoinRequests } from '../api';

/** Who is waiting to be let in. Only the host asks. */
export function useJoinRequests(code: string, isHost: boolean) {
  const [state, setState] = useState<JoinRequests>({ approval: false, waiting: [] });
  const refresh = useCallback(() => api.joinRequests(code).then(setState, () => {}), [code]);
  useEffect(() => {
    if (!isHost) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [isHost, refresh]);
  return { ...state, refresh };
}
