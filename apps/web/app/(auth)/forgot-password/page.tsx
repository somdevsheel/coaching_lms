'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, ErrorState, Input, Notice } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setMessage(
        (await api.post<{ message: string }>('/auth/forgot-password', { identifier })).message,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      {message ? (
        <Notice>{message}</Notice>
      ) : (
        <p className="muted text-sm">We will send a reset link to your email or mobile number.</p>
      )}
      {error && <ErrorState message={error} />}
      {!message && (
        <>
          <Input
            label="Email or mobile number"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
          <Button type="submit" className="w-full" loading={busy} disabled={identifier.length < 3}>
            Send reset link
          </Button>
        </>
      )}
      <Link href="/login" className="block text-center text-sm text-brand-600 hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
