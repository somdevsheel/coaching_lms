'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, EmptyState, ErrorState, Loading, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { duration, type Recording } from '@/lib/recordings';

const STATUS: Record<Recording['status'], { label: string; color: 'red' | 'amber' | 'green' }> = {
  RECORDING: { label: 'recording now', color: 'red' },
  PROCESSING: { label: 'processing', color: 'amber' },
  READY: { label: 'ready', color: 'green' },
  FAILED: { label: 'failed', color: 'red' },
};

/** Watched position saved by the player page (seconds), for "resume" hints. */
function savedPosition(id: string): number {
  if (typeof window === 'undefined') return 0;
  return Number(localStorage.getItem(`rec-pos:${id}`) ?? 0);
}

export default function RecordingsPage() {
  const { user } = useAuth();
  const [batchId, setBatchId] = useState('');
  const q = useQuery({
    queryKey: ['recordings'],
    queryFn: () => api.get<Recording[]>('/recordings'),
    // Keep "processing" items moving to "ready" without a reload.
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.status === 'RECORDING' || r.status === 'PROCESSING')
        ? 20_000
        : false,
  });
  const batches = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of q.data ?? []) m.set(r.batch.id, r.batch.name);
    return [...m].map(([value, label]) => ({ value, label }));
  }, [q.data]);
  const rows = (q.data ?? []).filter((r) => !batchId || r.batch.id === batchId);
  const byDay = useMemo(() => {
    const groups = new Map<string, Recording[]>();
    for (const r of rows) {
      const day = formatDateTime(r.classStartsAt, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      groups.set(day, [...(groups.get(day) ?? []), r]);
    }
    return [...groups];
  }, [rows]);

  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="Class recordings"
        description={
          user?.type === 'STUDENT'
            ? 'Rewatch your online classes. Pause, rewind and pick up where you left off.'
            : 'Online classes are recorded automatically and published to the batch when they end.'
        }
        actions={
          batches.length > 1 ? (
            <div className="w-56">
              <Select
                label="Batch"
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                options={batches}
                placeholder="All batches"
              />
            </div>
          ) : undefined
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon="play"
          title="No recordings yet"
          description="Recordings of online classes appear here a few minutes after the class ends."
        />
      ) : (
        <div className="space-y-8">
          {byDay.map(([day, items]) => (
            <section key={day}>
              <h2 className="muted mb-3 text-xs font-semibold uppercase tracking-wider">{day}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((r) => {
                  const pos = savedPosition(r.id);
                  const pct = r.durationSec && pos ? Math.min(100, (pos / r.durationSec) * 100) : 0;
                  const ready = r.status === 'READY';
                  const body = (
                    <div className="surface shadow-card group h-full overflow-hidden rounded-2xl border transition hover:-translate-y-0.5 hover:border-brand-300 dark:hover:border-brand-700">
                      <div className="brand-gradient relative flex aspect-video items-center justify-center text-white">
                        <div className="bg-dots absolute inset-0 opacity-40" />
                        <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/30 backdrop-blur transition group-hover:scale-105">
                          <Icon name={ready ? 'play' : 'clock'} size={28} />
                        </span>
                        {r.durationSec ? (
                          <span className="absolute bottom-2 right-2 rounded-md bg-black/50 px-1.5 py-0.5 text-xs font-medium tabular-nums">
                            {duration(r.durationSec)}
                          </span>
                        ) : null}
                        {pct > 0 && (
                          <span className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                            <span className="block h-full bg-white" style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </div>
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold leading-snug">{r.title}</p>
                          {!ready && (
                            <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
                          )}
                        </div>
                        <p className="muted mt-1 text-sm">
                          {r.batch.name}
                          {r.teacher ? ` · ${r.teacher}` : ''}
                        </p>
                        <p className="muted mt-0.5 text-xs">
                          {formatDateTime(r.classStartsAt, { hour: 'numeric', minute: '2-digit' })}
                          {pct > 0 && pct < 95
                            ? ' · Continue watching'
                            : pct >= 95
                              ? ' · Watched'
                              : ''}
                        </p>
                        {r.status === 'FAILED' && r.error && (
                          <p className="mt-2 text-xs text-red-600">{r.error}</p>
                        )}
                      </div>
                    </div>
                  );
                  return (
                    <li key={r.id}>
                      {ready ? (
                        <Link href={`/recordings/${r.id}`} className="block h-full rounded-2xl">
                          {body}
                        </Link>
                      ) : (
                        body
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
