'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, ErrorState, Input, Loading, Notice } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

function Verify() {
  const params = useSearchParams();
  const token = params.get('token');
  const [phone, setPhone] = useState(params.get('phone') ?? '');
  const [code, setCode] = useState('');
  const [state, setState] = useState<'idle' | 'working' | 'done'>(token ? 'working' : 'idle');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .post('/auth/verify-email', { token })
      .then(() => setState('done'))
      .catch((err) => {
        setError(errorMessage(err));
        setState('idle');
      });
  }, [token]);

  async function verifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setState('working');
    try {
      await api.post('/auth/otp/verify', { phone, code });
      setState('done');
    } catch (err) {
      setError(errorMessage(err));
      setState('idle');
    }
  }

  if (state === 'working') return <Loading label="Verifying…" />;
  if (state === 'done')
    return (
      <div className="space-y-4">
        <Notice>Your account is verified.</Notice>
        <Link href="/login" className="text-brand-600 underline">
          Continue to sign in
        </Link>
      </div>
    );
  return (
    <form className="space-y-4" onSubmit={verifyOtp}>
      <h1 className="text-2xl font-semibold tracking-tight">Verify your account</h1>
      {error && <ErrorState message={error} />}
      {!token && (
        <>
          <Input label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input
            label="6-digit code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <Button type="submit" className="w-full" disabled={code.length !== 6 || !phone}>
            Verify
          </Button>
          <button
            type="button"
            className="text-sm text-brand-600 underline"
            onClick={() => api.post('/auth/otp/request', { phone }).catch(() => undefined)}
          >
            Send a new code
          </button>
        </>
      )}
    </form>
  );
}

export default function VerifyPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
