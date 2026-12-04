'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Icon } from '@/components/icons';
import { Badge, EmptyState, ErrorState, Loading, PageHeader } from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { relativeTime } from '@/lib/time';
import type { ExamRow } from '@/lib/types';

type MyExam = ExamRow & {
  myAttempt: { status: string; submittedAt: string | null; score: number | null } | null;
};

const primary =
  'inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm shadow-brand-600/25 transition hover:bg-brand-700';
const secondary =
  'surface shadow-card inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:bg-[var(--surface-2)]';

type Bucket = 'open' | 'upcoming' | 'done';

function classify(e: MyExam, now: number): { bucket: Bucket; action: ReactNode } {
  const open = now >= new Date(e.startsAt).getTime() && now < new Date(e.endsAt).getTime();
  const future = now < new Date(e.startsAt).getTime();
  if (e.status === 'RESULTS_PUBLISHED')
    return {
      bucket: 'done',
      action: (
        <Link className={secondary} href={`/my/exams/${e.id}/result`}>
          <Icon name="trophy" size={16} />
          View result
        </Link>
      ),
    };
  if (e.mode === 'OFFLINE')
    return {
      bucket: future ? 'upcoming' : 'done',
      action: <Badge>{future ? 'In the classroom' : 'Awaiting results'}</Badge>,
    };
  if (e.myAttempt && e.myAttempt.status !== 'IN_PROGRESS')
    return { bucket: 'done', action: <Badge color="blue">Submitted · awaiting results</Badge> };
  if (open)
    return {
      bucket: 'open',
      action: (
        <Link className={primary} href={`/my/exams/${e.id}`}>
          <Icon name="play" size={16} />
          {e.myAttempt?.status === 'IN_PROGRESS' ? 'Continue test' : 'Start test'}
        </Link>
      ),
    };
  if (future)
    return {
      bucket: 'upcoming',
      action: <Badge color="amber">Opens {relativeTime(e.startsAt)}</Badge>,
    };
  return { bucket: 'done', action: <Badge color="red">Missed</Badge> };
}

function ExamCard({ e, action, highlight }: { e: MyExam; action: ReactNode; highlight?: boolean }) {
  return (
    <li
      className={`surface shadow-card flex flex-wrap items-center gap-4 rounded-2xl border p-4 sm:p-5 ${highlight ? 'border-brand-300 ring-2 ring-brand-500/15 dark:border-brand-700' : ''}`}
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${e.mode === 'ONLINE' ? 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300'}`}
      >
        <Icon name={e.mode === 'ONLINE' ? 'monitor' : 'fileText'} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{e.title}</p>
        <p className="muted mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <span>{e.subject?.name ?? 'General'}</span>
          <span className="inline-flex items-center gap-1">
            <Icon name="calendar" size={12} />
            {formatDateTime(e.startsAt)} –{' '}
            {formatDateTime(e.endsAt, { hour: 'numeric', minute: '2-digit' })}
          </span>
          {e.durationMinutes ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="clock" size={12} />
              {e.durationMinutes} min
            </span>
          ) : null}
          <span>{Number(e.maxMarks)} marks</span>
        </p>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

const SECTIONS: { key: Bucket; title: string; empty?: string }[] = [
  { key: 'open', title: 'Open now' },
  { key: 'upcoming', title: 'Upcoming' },
  { key: 'done', title: 'Past exams' },
];

export default function MyExamsPage() {
  const q = useQuery({ queryKey: ['my-exams'], queryFn: () => api.get<MyExam[]>('/exams/me') });
  const now = Date.now();
  const items = (q.data ?? []).map((e) => ({ e, ...classify(e, now) }));
  return (
    <>
      <PageHeader
        eyebrow="My space"
        title="Exams"
        description="Online tests are timed and save your answers as you go. Times are in IST."
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !items.length ? (
        <EmptyState
          icon="clipboard"
          title="No exams scheduled"
          description="Exams for your batches will appear here."
        />
      ) : (
        <div className="space-y-8">
          {SECTIONS.map(({ key, title }) => {
            const list = items.filter((i) => i.bucket === key);
            if (!list.length) return null;
            return (
              <section key={key}>
                <h2 className="muted mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
                  {key === 'open' && (
                    <span
                      className="h-2 w-2 animate-pulse rounded-full bg-emerald-500"
                      aria-hidden
                    />
                  )}
                  {title} <span className="font-normal">· {list.length}</span>
                </h2>
                <ul className="space-y-3">
                  {list.map(({ e, action }) => (
                    <ExamCard key={e.id} e={e} action={action} highlight={key === 'open'} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
