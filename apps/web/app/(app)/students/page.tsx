'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PERMISSIONS, STUDENT_STATUSES } from '@cip/shared-types';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Table,
} from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName, useList } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface StudentRow {
  id: string;
  studentCode: string;
  status: string;
  admissionDate: string | null;
  user: {
    email: string | null;
    phone: string | null;
    profile: { firstName: string; lastName: string };
  };
  batches: { batch: { id: string; name: string } }[];
}

function Students() {
  const { user } = useAuth();
  const initialStatus = useSearchParams().get('status') ?? '';
  const [status, setStatus] = useState(initialStatus);
  const list = useList<StudentRow>('/students', { status: status || undefined });

  return (
    <>
      <PageHeader
        title="Students"
        description="Admissions and student records."
        actions={
          <>
            {can(user, PERMISSIONS.STUDENTS_IMPORT) && (
              <Link href="/students/import">
                <Button variant="secondary">Import CSV</Button>
              </Link>
            )}
            {can(user, PERMISSIONS.STUDENTS_CREATE) && (
              <Link href="/students/new">
                <Button>New admission</Button>
              </Link>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px]">
        <Input
          label="Search"
          placeholder="Name, student ID, email or phone"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
        <Select
          label="Status"
          value={status}
          placeholder="All statuses"
          onChange={(e) => {
            setStatus(e.target.value);
            list.setPage(1);
          }}
          options={STUDENT_STATUSES.map((s) => ({
            value: s,
            label: s.replace(/_/g, ' ').toLowerCase(),
          }))}
        />
      </div>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState
          title="No students found"
          description={
            list.search || status
              ? 'Try a different search or filter.'
              : 'Admit your first student to get started.'
          }
        />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/students/${r.id}`}
            columns={[
              { header: 'Name', cell: (r) => fullName(r.user.profile) },
              {
                header: 'Student ID',
                cell: (r) => <span className="font-mono text-xs">{r.studentCode}</span>,
              },
              { header: 'Contact', cell: (r) => r.user.email ?? r.user.phone ?? '—' },
              {
                header: 'Batches',
                cell: (r) => r.batches.map((b) => b.batch.name).join(', ') || '—',
              },
              { header: 'Admitted', cell: (r) => formatDate(r.admissionDate) },
              { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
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

export default function StudentsPage() {
  return (
    <Suspense>
      <Students />
    </Suspense>
  );
}
