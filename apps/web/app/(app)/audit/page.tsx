'use client';

import {
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  Person,
  Table,
  hashIndex,
} from '@/components/ui';
import { errorMessage, formatDateTime } from '@/lib/api';
import { useList } from '@/lib/hooks';
import { relativeTime } from '@/lib/time';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorUserId: string | null;
  actor: { name: string | null; email: string | null } | null;
  ipAddress: string | null;
  createdAt: string;
}

const TONES = [
  'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
  'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
  'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
  'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200',
];

/** "student.status_changed" → area "student", verb "status changed". */
function ActionLabel({ action }: { action: string }) {
  const [area, ...rest] = action.split('.');
  const verb = rest.join(' ').replace(/_/g, ' ');
  return (
    <span className="flex items-center gap-2">
      <span
        className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${TONES[hashIndex(area ?? '', TONES.length)]}`}
      >
        {(area ?? '').replace(/_/g, ' ')}
      </span>
      <span className="first-letter:uppercase">{verb || action}</span>
    </span>
  );
}

export default function AuditPage() {
  const list = useList<AuditRow>('/audit-logs', {}, 50);
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Audit log"
        description="Every administrative change, newest first. Entries cannot be edited or deleted."
      />
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState icon="scroll" title="No entries yet" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              {
                header: 'When',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block whitespace-nowrap">{formatDateTime(r.createdAt)}</span>
                    <span className="muted block text-xs">{relativeTime(r.createdAt)}</span>
                  </span>
                ),
              },
              { header: 'Action', cell: (r) => <ActionLabel action={r.action} /> },
              {
                header: 'Record',
                cell: (r) => (
                  <span className="muted text-xs">
                    {r.entityType.replace(/_/g, ' ')}
                    {r.entityId ? (
                      <span className="ml-1 font-mono">#{r.entityId.slice(0, 8)}</span>
                    ) : null}
                  </span>
                ),
              },
              {
                header: 'By',
                cell: (r) =>
                  r.actor ? (
                    <Person
                      size="sm"
                      name={r.actor.name || r.actor.email || 'Unknown user'}
                      sub={r.actor.name ? r.actor.email : undefined}
                    />
                  ) : r.actorUserId ? (
                    <span className="muted font-mono text-xs">{r.actorUserId.slice(0, 8)}</span>
                  ) : (
                    <span className="muted">System</span>
                  ),
              },
              {
                header: 'IP',
                cell: (r) => <span className="muted font-mono text-xs">{r.ipAddress ?? '—'}</span>,
              },
            ]}
          />
          <Pagination
            page={list.page}
            pageSize={list.pageSize}
            total={list.data.total}
            onPage={list.setPage}
          />
        </>
      )}
    </>
  );
}
