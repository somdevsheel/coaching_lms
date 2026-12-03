'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { changePasswordSchema } from '@cip/validation';
import type { SessionInfo } from '@cip/shared-types';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Notice,
  PageHeader,
} from '@/components/ui';
import { useForm } from '@/components/form';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MfaCard } from '@/components/mfa-card';
import { useState } from 'react';

export default function AccountPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.get<SessionInfo[]>('/auth/sessions'),
  });
  const history = useQuery({
    queryKey: ['login-history'],
    queryFn: () =>
      api.get<
        {
          id: string;
          success: boolean;
          reason: string | null;
          ipAddress: string | null;
          createdAt: string;
        }[]
      >('/auth/login-history'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const f = useForm({ currentPassword: '', newPassword: '' });
  const [changed, setChanged] = useState(false);

  return (
    <>
      <PageHeader
        title="My account"
        description={`${user?.firstName} ${user?.lastName} · ${user?.email ?? user?.phone}`}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <div id="mfa" className="lg:col-span-2">
          <MfaCard />
        </div>
        <Card title="Change password">
          {changed && (
            <div className="mb-3">
              <Notice>Password changed. Your other devices were signed out.</Notice>
            </div>
          )}
          <form
            className="space-y-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              f.submit(changePasswordSchema, f.values, async (d) => {
                await api.post('/auth/change-password', d);
                f.reset();
                setChanged(true);
                qc.invalidateQueries({ queryKey: ['sessions'] });
              });
            }}
          >
            {f.error && <ErrorState message={f.error} />}
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              {...f.bind('currentPassword')}
            />
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              hint="At least 10 characters with a letter and a number"
              {...f.bind('newPassword')}
            />
            <Button type="submit" loading={f.busy}>
              Change password
            </Button>
          </form>
        </Card>
        <Card title="Signed-in devices">
          {sessions.isLoading ? (
            <Loading />
          ) : sessions.error ? (
            <ErrorState message={errorMessage(sessions.error)} />
          ) : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {sessions.data!.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <p className="font-medium">
                      {s.deviceName ?? s.platform ?? 'Unknown device'}{' '}
                      {s.current && <Badge color="green">this device</Badge>}
                    </p>
                    <p className="muted text-xs">
                      Last active {formatDateTime(s.lastUsedAt)} · {s.ipAddress ?? 'unknown IP'}
                    </p>
                  </div>
                  {!s.current && (
                    <Button
                      variant="secondary"
                      loading={revoke.isPending && revoke.variables === s.id}
                      onClick={() => revoke.mutate(s.id)}
                    >
                      Sign out
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent sign-in activity" className="lg:col-span-2">
          {history.data && (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {history.data.slice(0, 15).map((h) => (
                <li key={h.id} className="flex justify-between py-2">
                  <span>
                    {formatDateTime(h.createdAt)} · {h.ipAddress ?? 'unknown IP'}
                  </span>
                  {h.success ? (
                    <Badge color="green">success</Badge>
                  ) : (
                    <Badge color="red">{h.reason?.replace(/_/g, ' ') ?? 'failed'}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
