'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/icons';
import { EmptyState, ErrorState, Loading, PageHeader, StatusBadge } from '@/components/ui';
import type { BatchRow } from '@/lib/types';
import { errorMessage, formatDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useList } from '@/lib/hooks';

function Fact({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <Icon name={icon} size={15} className="muted shrink-0" />
      <span className="min-w-0 truncate">{children}</span>
    </li>
  );
}

export default function MyBatchesPage() {
  const { user } = useAuth();
  const teacher = user?.type === 'TEACHER';
  const list = useList<BatchRow>('/batches');
  return (
    <>
      <PageHeader
        eyebrow="My space"
        title="My batches"
        description={
          teacher ? 'Batches you are assigned to teach.' : 'Batches you are enrolled in.'
        }
      />
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState
          icon="layers"
          title="No batches yet"
          description={
            user?.type === 'STUDENT'
              ? 'You will appear here once the institute places you in a batch.'
              : undefined
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {list.data.items.map((b) => {
            const body = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                    <Icon name="layers" size={20} />
                  </span>
                  <StatusBadge status={b.status} />
                </div>
                <p className="mt-4 font-semibold">{b.name}</p>
                <p className="muted font-mono text-xs">{b.code}</p>
                <ul className="mt-4 space-y-2 text-sm">
                  <Fact icon="book">{b.course.title}</Fact>
                  <Fact icon="mapPin">{b.classroom?.name ?? 'No fixed classroom'}</Fact>
                  <Fact icon="calendar">
                    {formatDate(b.startDate)} – {b.endDate ? formatDate(b.endDate) : 'ongoing'}
                  </Fact>
                  {teacher && (
                    <Fact icon="users">
                      {b._count.students} student{b._count.students === 1 ? '' : 's'}
                      {b.capacity ? ` of ${b.capacity}` : ''}
                    </Fact>
                  )}
                </ul>
              </>
            );
            const cls = 'surface shadow-card block rounded-2xl border p-5 transition';
            return teacher ? (
              <Link
                key={b.id}
                href={`/batches/${b.id}`}
                className={`${cls} hover:-translate-y-0.5 hover:border-brand-300 dark:hover:border-brand-700`}
              >
                {body}
              </Link>
            ) : (
              <div key={b.id} className={cls}>
                {body}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
