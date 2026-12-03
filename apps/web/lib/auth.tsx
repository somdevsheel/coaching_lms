'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthUser, MfaChallengeResponse } from '@cip/shared-types';
import { api } from './api';

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<AuthUser | MfaChallengeResponse>;
  loginMfa: (
    mfaToken: string,
    factor: { code?: string; recoveryCode?: string },
  ) => Promise<AuthUser>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      if (!api.hasAccessToken() && !(await api.refresh())) {
        setUser(null);
        return;
      }
      setUser(await api.me());
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    reload().finally(() => setLoading(false));
  }, [reload]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      reload,
      login: async (identifier, password) => {
        const u = await api.login(identifier, password, navigator.userAgent.slice(0, 90));
        if (!('mfaToken' in u)) setUser(u);
        return u;
      },
      loginMfa: async (mfaToken, factor) => {
        const u = await api.loginMfa(mfaToken, factor, navigator.userAgent.slice(0, 90));
        setUser(u);
        return u;
      },
      logout: async () => {
        await api.logout();
        setUser(null);
      },
    }),
    [user, loading, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
