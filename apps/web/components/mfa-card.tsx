'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import type { MfaStatus } from '@cip/shared-types';
import { Badge, Button, Card, ErrorState, Input, Loading, Notice } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Stage =
  | { kind: 'idle' }
  | { kind: 'password' }
  | { kind: 'scan'; secret: string; otpauthUrl: string; qr: string }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'disable' }
  | { kind: 'regenerate' };

/** Enrol, view and manage TOTP two-factor authentication. */
export function MfaCard() {
  const { reload } = useAuth();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['mfa'], queryFn: () => api.get<MfaStatus>('/auth/mfa') });
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setCode('');
  }, [stage.kind]);

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ['mfa'] });
    await reload();
  };

  const setup = useMutation({
    mutationFn: () =>
      api.post<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup', { password }),
    onSuccess: async (r) => {
      setPassword('');
      setStage({ kind: 'scan', ...r, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1 }) });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const enable = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/mfa/enable', { code }),
    onSuccess: async (r) => {
      setStage({ kind: 'codes', codes: r.recoveryCodes });
      await done();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const regenerate = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/mfa/recovery-codes', { code }),
    onSuccess: async (r) => {
      setStage({ kind: 'codes', codes: r.recoveryCodes });
      await done();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const disable = useMutation({
    mutationFn: () => api.post('/auth/mfa/disable', { password, code }),
    onSuccess: async () => {
      setPassword('');
      setStage({ kind: 'idle' });
      await done();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = (fn: () => void) => (e: FormEvent) => {
    e.preventDefault();
    fn();
  };

  if (status.isLoading)
    return (
      <Card title="Two-factor authentication">
        <Loading />
      </Card>
    );
  const s = status.data;

  return (
    <Card
      title="Two-factor authentication"
      actions={
        s && (s.enabled ? <Badge color="green">on</Badge> : <Badge color="amber">off</Badge>)
      }
    >
      <div className="space-y-4 text-sm">
        {status.error && <ErrorState message={errorMessage(status.error)} />}
        {error && <ErrorState message={error} />}
        {s && !s.enabled && s.required && stage.kind === 'idle' && (
          <Notice tone="info">
            Your role requires two-factor authentication
            {s.enforced ? '. Set it up to continue using the admin tools.' : '.'}
          </Notice>
        )}

        {stage.kind === 'idle' && s && !s.enabled && (
          <>
            <p className="muted">
              Protect your account with a code from an authenticator app (Google Authenticator,
              Microsoft Authenticator, 1Password, etc.).
            </p>
            <Button onClick={() => setStage({ kind: 'password' })}>Set up two-factor</Button>
          </>
        )}

        {stage.kind === 'idle' && s?.enabled && (
          <>
            <p className="muted">
              Recovery codes remaining: <strong>{s.recoveryCodesRemaining}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setStage({ kind: 'regenerate' })}>
                New recovery codes
              </Button>
              {!(s.required && s.enforced) && (
                <Button variant="danger" onClick={() => setStage({ kind: 'disable' })}>
                  Turn off
                </Button>
              )}
            </div>
          </>
        )}

        {stage.kind === 'password' && (
          <form className="space-y-3" onSubmit={submit(() => setup.mutate())}>
            <Input
              label="Confirm your password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" loading={setup.isPending} disabled={!password}>
                Continue
              </Button>
              <Button variant="ghost" type="button" onClick={() => setStage({ kind: 'idle' })}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {stage.kind === 'scan' && (
          <form className="space-y-3" onSubmit={submit(() => enable.mutate())}>
            <p>
              Scan this QR code with your authenticator app, then enter the 6-digit code it shows.
            </p>
            <img
              src={stage.qr}
              alt="QR code for your authenticator app"
              className="h-44 w-44 rounded bg-white p-2"
            />
            <p className="muted break-all text-xs">
              Can&apos;t scan? Enter this key manually: <code>{stage.secret}</code>
            </p>
            <Input
              label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
            />
            <Button type="submit" loading={enable.isPending} disabled={code.length !== 6}>
              Turn on
            </Button>
          </form>
        )}

        {stage.kind === 'codes' && (
          <div className="space-y-3">
            <Notice>
              Save these recovery codes somewhere safe. Each one signs you in once if you lose your
              phone. They will not be shown again.
            </Notice>
            <ul className="grid grid-cols-2 gap-1 font-mono text-sm" aria-label="Recovery codes">
              {stage.codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => navigator.clipboard?.writeText(stage.codes.join('\n'))}
              >
                Copy
              </Button>
              <Button onClick={() => setStage({ kind: 'idle' })}>I&apos;ve saved them</Button>
            </div>
          </div>
        )}

        {stage.kind === 'regenerate' && (
          <form className="space-y-3" onSubmit={submit(() => regenerate.mutate())}>
            <p className="muted">Your old recovery codes will stop working.</p>
            <Input
              label="Code from your authenticator app"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
            />
            <div className="flex gap-2">
              <Button type="submit" loading={regenerate.isPending} disabled={code.length !== 6}>
                Generate
              </Button>
              <Button variant="ghost" type="button" onClick={() => setStage({ kind: 'idle' })}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {stage.kind === 'disable' && (
          <form className="space-y-3" onSubmit={submit(() => disable.mutate())}>
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Input
              label="Code from your authenticator app"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
            />
            <div className="flex gap-2">
              <Button
                variant="danger"
                type="submit"
                loading={disable.isPending}
                disabled={!password || code.length !== 6}
              >
                Turn off two-factor
              </Button>
              <Button variant="ghost" type="button" onClick={() => setStage({ kind: 'idle' })}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
