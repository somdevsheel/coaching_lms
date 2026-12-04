'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { registerStudentSchema } from '@cip/validation';
import { Button, ErrorState, Input, Notice } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function RegisterPage() {
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    acceptPrivacyPolicy: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = registerStudentSchema.safeParse({
      ...form,
      email: form.email || undefined,
      phone: form.phone || undefined,
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await api.post<{ message: string; verification: 'email' | 'phone' }>(
        '/auth/register',
        parsed.data,
      );
      setDone(
        res.verification === 'phone'
          ? `${res.message} Enter it on the verification page.`
          : res.message,
      );
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Check your inbox</h1>
        <Notice>{done}</Notice>
        {form.phone && !form.email && (
          <Link
            className="text-brand-600 underline"
            href={`/verify-email?phone=${encodeURIComponent(form.phone)}`}
          >
            Enter verification code
          </Link>
        )}
        <p className="text-sm">
          <Link href="/login" className="text-brand-600 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    );

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student registration</h1>
        <p className="muted mt-1 text-sm">Create an account to apply for courses.</p>
      </div>
      {error && <ErrorState message={error} />}
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="First name"
          value={form.firstName}
          onChange={set('firstName')}
          error={errors.firstName}
          autoComplete="given-name"
        />
        <Input
          label="Last name"
          value={form.lastName}
          onChange={set('lastName')}
          error={errors.lastName}
          autoComplete="family-name"
        />
      </div>
      <Input
        label="Email"
        type="email"
        value={form.email}
        onChange={set('email')}
        error={errors.email}
        autoComplete="email"
        hint="Email or mobile number is required"
      />
      <Input
        label="Mobile number"
        type="tel"
        value={form.phone}
        onChange={set('phone')}
        error={errors.phone}
        autoComplete="tel"
        placeholder="98765 43210"
      />
      <Input
        label="Password"
        type="password"
        value={form.password}
        onChange={set('password')}
        error={errors.password}
        autoComplete="new-password"
        hint="At least 10 characters with a letter and a number"
      />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={form.acceptPrivacyPolicy}
          onChange={(e) => setForm({ ...form, acceptPrivacyPolicy: e.target.checked })}
        />
        <span>
          I have read the{' '}
          <Link href="/privacy" className="text-brand-600 underline">
            privacy notice
          </Link>{' '}
          and consent to the processing of my personal data for admission and learning purposes. If
          I am under 18, my parent or guardian has consented.
        </span>
      </label>
      {errors.acceptPrivacyPolicy && (
        <p className="text-xs text-red-600">{errors.acceptPrivacyPolicy}</p>
      )}
      <Button type="submit" className="w-full" loading={busy}>
        Create account
      </Button>
      <p className="text-center text-sm">
        Already registered?{' '}
        <Link href="/login" className="text-brand-600 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
