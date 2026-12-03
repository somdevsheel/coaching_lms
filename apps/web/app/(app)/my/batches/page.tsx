'use client';

import { EmptyState, ErrorState, Loading, PageHeader, StatusBadge, Table } from '@/components/ui';
import type { BatchRow } from '@/lib/types';
import { errorMessage, formatDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useList } from '@/lib/hooks';

export default function MyBatchesPage() {
  const { user } = useAuth();
  const list = useList<BatchRow>('/batches');
  return (
    <>
      <PageHeader
        title="My batches"
        description={
          user?.type === 'TEACHER'
            ? 'Batches you are assigned to teach.'
            : 'Batches you are enrolled in.'
        }
      />
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState
          title="No batches yet"
          description={
            user?.type === 'STUDENT'
              ? 'You will appear here once the institute places you in a batch.'
              : undefined
          }
        />
      ) : (
        <Table
          rows={list.data.items}
          rowKey={(r) => r.id}
          rowHref={user?.type === 'TEACHER' ? (r) => `/batches/${r.id}` : undefined}
          columns={[
            { header: 'Batch', cell: (r) => r.name },
            { header: 'Course', cell: (r) => r.course.title },
            { header: 'Classroom', cell: (r) => r.classroom?.name ?? '—' },
            {
              header: 'Dates',
              cell: (r) => `${formatDate(r.startDate)} – ${formatDate(r.endDate)}`,
            },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
    </>
  );
}
