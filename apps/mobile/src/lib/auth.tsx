import type { AuthUser } from '@cip/shared-types';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as Device from 'expo-device';
import { api, setOnSessionExpired } from './api';
import { registerForPush, unregisterPush } from './push';

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  /** Returns an MFA token when a second factor is needed. */
  login: (identifier: string, password: string) => Promise<{ mfaToken?: string }>;
  loginMfa: (mfaToken: string, factor: { code?: string; recoveryCode?: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const deviceName = () =>
  `${Device.manufacturer ?? ''} ${Device.modelName ?? 'device'}`.trim().slice(0, 90);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setOnSessionExpired(() => setUser(null));
    (async () => {
      try {
        if (await api.refresh()) setUser(await api.me());
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (user) void registerForPush();
  }, [user]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await api.login(identifier, password, deviceName());
    if ('mfaToken' in res) return { mfaToken: res.mfaToken };
    setUser(res);
    return {};
  }, []);

  const loginMfa = useCallback(
    async (mfaToken: string, factor: { code?: string; recoveryCode?: string }) => {
      setUser(await api.loginMfa(mfaToken, factor, deviceName()));
    },
    [],
  );

  const logout = useCallback(async () => {
    await unregisterPush();
    await api.logout();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, loginMfa, logout }),
    [user, loading, login, loginMfa, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
