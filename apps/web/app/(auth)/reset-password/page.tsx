'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { passwordSchema } from '@cip/validation';
import { Button, ErrorState, Input, Notice } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

function Reset() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return setFieldError(parsed.error.issues[0].message);
    if (password !== confirm) return setFieldError('Passwords do not match');
    setFieldError(undefined);
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!token)
    return (
      <ErrorState message="This link is incomplete. Request a new one from the sign-in page." />
    );
  if (done)
    return (
      <div className="space-y-4">
        <Notice>Your password has been set. All other sessions were signed out.</Notice>
        <Link href="/login" className="text-brand-600 underline">
          Sign in
        </Link>
      </div>
    );
  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      {error && <ErrorState message={error} />}
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint="At least 10 characters with a letter and a number"
      />
      <Input
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={fieldError}
      />
      <Button type="submit" className="w-full" loading={busy}>
        Set password
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}
