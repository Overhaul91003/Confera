import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type User } from './api';

interface Session {
  /** undefined while we're still finding out. */
  user: User | null | undefined;
  setUser: (user: User | null) => void;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>();
  useEffect(() => {
    api.me().then((result) => setUser(result.user), () => setUser(null));
  }, []);
  const value = useMemo(() => ({ user, setUser }), [user]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession() {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession needs SessionProvider');
  return session;
}
