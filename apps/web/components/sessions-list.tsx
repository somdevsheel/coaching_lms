'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  api,
  dayRange,
  errorMessage,
  formatDateTime,
  instituteDate,
  instituteDayOf,
} from '@/lib/api';
import { fullName } from '@/lib/hooks';
import { Icon } from './icons';
import { EmptyState, ErrorState, Loading, hashIndex } from './ui';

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

const ACCENTS = [
  'bg-brand-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-sky-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-teal-500',
];

const time = (iso: string) => formatDateTime(iso, { hour: 'numeric', minute: '2-digit' });

/** "Today", "Tomorrow", "Yesterday" or e.g. "Monday, 7 December". */
export function dayLabel(day: string) {
  const rel: Record<string, string> = {
    [instituteDate(0)]: 'Today',
    [instituteDate(1)]: 'Tomorrow',
    [instituteDate(-1)]: 'Yesterday',
  };
  const long = formatDateTime(`${day}T12:00:00+05:30`, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return rel[day] ? `${rel[day]} · ${long}` : long;
}

export function DayHeading({ day, count, first }: { day: string; count: number; first?: boolean }) {
  const today = day === instituteDate(0);
  return (
    <div
      className={`mb-1 flex items-center gap-2 ${first ? '' : 'border-theme mt-4 border-t pt-4'}`}
    >
      <h3
        className={`text-xs font-semibold uppercase tracking-wider ${today ? 'text-brand-600 dark:text-brand-400' : 'muted'}`}
      >
        {dayLabel(day)}
      </h3>
      <span className="muted text-xs">
        · {count} {count === 1 ? 'class' : 'classes'}
      </span>
    </div>
  );
}

function ModeTag({ mode, room }: { mode: string; room?: string | null }) {
  const online = mode === 'ONLINE';
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name={online ? 'monitor' : 'mapPin'} size={13} />
      {online
        ? 'Online'
        : mode === 'HYBRID'
          ? `Hybrid${room ? ` · ${room}` : ''}`
          : (room ?? 'In person')}
    </span>
  );
}

/** One class in a list: time, subject accent, details, status and actions. */
export function ClassItem({
  s,
  action,
  showDate,
}: {
  s: SessionRow;
  action?: ReactNode;
  /** Show the date in the time column (for lists not grouped by day). */
  showDate?: boolean;
}) {
  const cancelled = s.status === 'CANCELLED';
  const live = isLiveWindow(s);
  const now = Date.now();
  const ongoing =
    !cancelled && now >= new Date(s.startsAt).getTime() && now <= new Date(s.endsAt).getTime();
  const done = s.status === 'COMPLETED' || (!cancelled && now > new Date(s.endsAt).getTime());
  const subject = s.subject?.name ?? s.title ?? 'Class';
  return (
    <li
      className={`group flex items-stretch gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-[var(--surface-2)] sm:gap-4 ${cancelled ? 'opacity-70' : ''}`}
    >
      <div className="w-[76px] shrink-0 whitespace-nowrap pt-0.5 text-right leading-tight">
        {showDate && (
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-400">
            {formatDateTime(s.startsAt, { day: 'numeric', month: 'short' })}
          </p>
        )}
        <p className="text-sm font-semibold tabular-nums">{time(s.startsAt)}</p>
        <p className="muted text-xs tabular-nums">{time(s.endsAt)}</p>
      </div>
      <span
        aria-hidden
        className={`w-1 shrink-0 rounded-full ${cancelled ? 'bg-slate-300 dark:bg-slate-600' : ACCENTS[hashIndex(subject, ACCENTS.length)]}`}
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className={`truncate text-sm font-semibold ${cancelled ? 'line-through' : ''}`}>
            {subject}
            <span className="muted font-normal"> · {s.batch.name}</span>
          </p>
          <p className="muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1">
              <Icon name="user" size={13} />
              {fullName(s.teacher.user.profile)}
            </span>
            <ModeTag mode={s.mode} room={s.classroom?.name} />
            {s.title && s.subject && (
              <span className="inline-flex items-center gap-1">
                <Icon name="tag" size={13} />
                {s.title}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {cancelled ? (
            <StatusPill tone="red" icon="xCircle">
              Cancelled
            </StatusPill>
          ) : live ? (
            <Link
              href={`/live/${s.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-brand-600/30 transition-colors hover:bg-brand-700"
            >
              <span className="relative flex h-2 w-2" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
              </span>
              Join live class
            </Link>
          ) : ongoing ? (
            <StatusPill tone="green" icon="clock">
              In progress
            </StatusPill>
          ) : done ? (
            <StatusPill tone="gray" icon="checkCircle">
              Done
            </StatusPill>
          ) : null}
          {action}
        </div>
      </div>
    </li>
  );
}

function StatusPill({
  tone,
  icon,
  children,
}: {
  tone: 'red' | 'green' | 'gray';
  icon: 'xCircle' | 'clock' | 'checkCircle';
  children: ReactNode;
}) {
  const cls = {
    red: 'text-red-600 dark:text-red-400',
    green: 'text-emerald-600 dark:text-emerald-400',
    gray: 'muted',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${cls}`}>
      <Icon name={icon} size={14} />
      {children}
    </span>
  );
}

/** Classes grouped by institute day, in time order. */
export function ClassList({
  sessions,
  action,
  grouped = true,
}: {
  sessions: SessionRow[];
  action?: (s: SessionRow) => ReactNode;
  grouped?: boolean;
}) {
  const sorted = [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (!grouped)
    return (
      <ul className="-mx-2 space-y-0.5">
        {sorted.map((s) => (
          <ClassItem key={s.id} s={s} action={action?.(s)} showDate />
        ))}
      </ul>
    );
  const days = new Map<string, SessionRow[]>();
  for (const s of sorted) {
    const d = instituteDayOf(s.startsAt);
    days.set(d, [...(days.get(d) ?? []), s]);
  }
  return (
    <div>
      {[...days].map(([day, items], i) => (
        <section key={day} id={`day-${day}`} aria-label={dayLabel(day)} className="scroll-mt-24">
          <DayHeading day={day} count={items.length} first={i === 0} />
          <ul className="-mx-2 space-y-0.5">
            {items.map((s) => (
              <ClassItem key={s.id} s={s} action={action?.(s)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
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
  if (!q.data?.length) return <EmptyState icon="calendar" title={emptyText} />;
  // A single-day list (e.g. "Today's classes") needs no day heading.
  return <ClassList sessions={q.data} action={action} grouped={fromDate !== toDate} />;
}
