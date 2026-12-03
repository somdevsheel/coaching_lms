'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api, dayRange, errorMessage, formatDateTime } from '@/lib/api';
import { fullName } from '@/lib/hooks';
import { Badge, EmptyState, ErrorState, Loading, StatusBadge } from './ui';

export interface SessionRow {
  id: string;
  startsAt: string;
  endsAt: string;
  mode: string;
  status: string;
  title: string | null;
  batch: { id: string; code: string; name: string };
  subject: { name: string } | null;
  classroom: { name: string } | null;
  teacher: { user: { profile: { firstName: string; lastName: string } | null } };
}

/** Online/hybrid classes open their live room from 15 min before start to 30 min after end. */
export function isLiveWindow(s: Pick<SessionRow, 'mode' | 'status' | 'startsAt' | 'endsAt'>) {
  const now = Date.now();
  return (
    s.mode !== 'OFFLINE' &&
    s.status === 'SCHEDULED' &&
    now >= new Date(s.startsAt).getTime() - 15 * 60_000 &&
    now <= new Date(s.endsAt).getTime() + 30 * 60_000
  );
}

/** Lists classes in a date range from the (scoped) timetable endpoint. */
export function SessionsList({
  fromDate,
  toDate,
  path = '/timetable/me',
  query = {},
  emptyText = 'No classes scheduled.',
  action,
}: {
  fromDate: string;
  toDate: string;
  path?: string;
  query?: Record<string, string>;
  emptyText?: string;
  /** Optional per-row control (e.g. a link to take attendance). */
  action?: (s: SessionRow) => ReactNode;
}) {
  const range = dayRange(fromDate, toDate);
  const q = useQuery({
    queryKey: [path, range, query],
    queryFn: () => api.get<SessionRow[]>(path, { ...range, ...query }),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <EmptyState title={emptyText} />;
  return (
    <ul className="divide-y divide-[var(--border)]">
      {q.data.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-medium">
              {s.subject?.name ?? s.title ?? 'Class'} ·{' '}
              <span className="muted">{s.batch.name}</span>
            </p>
            <p className="muted text-sm">
              {formatDateTime(s.startsAt, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}{' '}
              – {formatDateTime(s.endsAt, { hour: 'numeric', minute: '2-digit' })} ·{' '}
              {fullName(s.teacher.user.profile)}
              {s.classroom ? ` · ${s.classroom.name}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge color={s.mode === 'ONLINE' ? 'blue' : 'gray'}>{s.mode.toLowerCase()}</Badge>
            {s.status !== 'SCHEDULED' && <StatusBadge status={s.status} />}
            {isLiveWindow(s) && (
              <Link
                href={`/live/${s.id}`}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                Live class
              </Link>
            )}
            {action?.(s)}
          </div>
        </li>
      ))}
    </ul>
  );
}
