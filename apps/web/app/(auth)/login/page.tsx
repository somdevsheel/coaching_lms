'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Button, ErrorState, Input } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { api, ApiError, errorMessage } from '@/lib/api';

function LoginForm() {
  const { login, loginMfa } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);

  function goNext() {
    const next = params.get('next');
    router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setUnverified(false);
    try {
      const res = await login(identifier, password);
      if ('mfaToken' in res) {
        setMfaToken(res.mfaToken);
        setPassword('');
        return;
      }
      goNext();
    } catch (err) {
      setUnverified(err instanceof ApiError && err.code === 'NOT_VERIFIED');
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onMfa(e: FormEvent) {
    e.preventDefault();
    if (!mfaToken) return;
    setBusy(true);
    setError(null);
    try {
      await loginMfa(mfaToken, useRecovery ? { recoveryCode: code } : { code });
      goNext();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_CHALLENGE_EXPIRED') {
        setMfaToken(null);
        setCode('');
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (mfaToken) {
    return (
      <form onSubmit={onMfa} className="space-y-5" noValidate>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Two-factor verification</h1>
          <p className="muted mt-1 text-sm">
            {useRecovery
              ? 'Enter one of your saved recovery codes. Each code works once.'
              : 'Enter the 6-digit code from your authenticator app.'}
          </p>
        </div>
        {error && <ErrorState message={error} />}
        <Input
          label={useRecovery ? 'Recovery code' : 'Authentication code'}
          autoComplete="one-time-code"
          inputMode={useRecovery ? 'text' : 'numeric'}
          autoFocus
          required
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
        />
        <Button type="submit" className="w-full" loading={busy} disabled={!code}>
          Verify
        </Button>
        <div className="flex justify-between text-sm">
          <button
            type="button"
            className="text-brand-600 hover:underline"
            onClick={() => {
              setUseRecovery((v) => !v);
              setCode('');
            }}
          >
            {useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
          </button>
          <button
            type="button"
            className="text-brand-600 hover:underline"
            onClick={() => {
              setMfaToken(null);
              setCode('');
              setError(null);
            }}
          >
            Start over
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="muted mt-1 text-sm">Sign in with your email address or mobile number.</p>
      </div>
      {error && <ErrorState message={error} />}
      {unverified && (
        <p className="text-sm">
          Didn&apos;t get the message?{' '}
          <button
            type="button"
            className="text-brand-600 underline"
            onClick={() =>
              api.post('/auth/resend-verification', { identifier }).catch(() => undefined)
            }
          >
            Resend verification
          </button>
        </p>
      )}
      <Input
        label="Email or mobile number"
        autoComplete="username"
        required
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
      />
      <Input
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="-mt-1 flex justify-end text-sm">
        <Link href="/forgot-password" className="font-medium text-brand-600 hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button
        type="submit"
        className="w-full py-2.5"
        loading={busy}
        disabled={!identifier || !password}
      >
        Sign in
      </Button>
      <p className="muted border-theme border-t pt-5 text-center text-sm">
        New student?{' '}
        <Link href="/register" className="font-medium text-brand-600 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
