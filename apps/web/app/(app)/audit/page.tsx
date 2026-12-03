'use client';

import { EmptyState, ErrorState, Loading, PageHeader, Pagination, Table } from '@/components/ui';
import { errorMessage, formatDateTime } from '@/lib/api';
import { useList } from '@/lib/hooks';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorUserId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function AuditPage() {
  const list = useList<AuditRow>('/audit-logs', {}, 50);
  return (
    <>
      <PageHeader title="Audit log" description="Every administrative change, newest first." />
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState title="No entries" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              { header: 'When', cell: (r) => formatDateTime(r.createdAt) },
              { header: 'Action', cell: (r) => <code className="text-xs">{r.action}</code> },
              {
                header: 'Entity',
                cell: (r) => `${r.entityType}${r.entityId ? ` · ${r.entityId.slice(0, 8)}` : ''}`,
              },
              {
                header: 'Actor',
                cell: (r) => (r.actorUserId ? r.actorUserId.slice(0, 8) : 'system'),
              },
              { header: 'IP', cell: (r) => r.ipAddress ?? '—' },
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
