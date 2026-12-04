'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PERMISSIONS, STUDENT_STATUSES } from '@cip/shared-types';
import {
  Button,
  EmptyState,
  ErrorState,
  FilterSelect,
  Loading,
  PageHeader,
  Pagination,
  Person,
  SearchField,
  StatusBadge,
  Table,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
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
        eyebrow="Academics"
        title="Students"
        description="Admissions and student records."
        actions={
          <>
            {can(user, PERMISSIONS.STUDENTS_IMPORT) && (
              <Link href="/students/import">
                <Button variant="secondary">
                  <Icon name="download" size={16} className="rotate-180" />
                  Import CSV
                </Button>
              </Link>
            )}
            {can(user, PERMISSIONS.STUDENTS_CREATE) && (
              <Link href="/students/new">
                <Button>
                  <Icon name="plus" size={16} />
                  New admission
                </Button>
              </Link>
            )}
          </>
        }
      />
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.total} {list.data.total === 1 ? 'student' : 'students'}
            </span>
          ) : null
        }
      >
        <SearchField
          label="Search students"
          className="w-full sm:w-80"
          placeholder="Search name, ID, email or phone"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
        <FilterSelect
          label="Status"
          className="w-44"
          value={status}
          placeholder="All statuses"
          onChange={(e) => {
            setStatus(e.target.value);
            list.setPage(1);
          }}
          options={STUDENT_STATUSES.map((s) => ({
            value: s,
            label: s.charAt(0) + s.slice(1).replace(/_/g, ' ').toLowerCase(),
          }))}
        />
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState
          icon="graduation"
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
              {
                header: 'Student',
                cell: (r) => <Person name={fullName(r.user.profile)} sub={r.studentCode} />,
              },
              {
                header: 'Contact',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block">{r.user.email ?? '—'}</span>
                    {r.user.phone && <span className="muted block text-xs">{r.user.phone}</span>}
                  </span>
                ),
              },
              {
                header: 'Batches',
                cell: (r) =>
                  r.batches.length ? (
                    <span className="flex flex-wrap gap-1">
                      {r.batches.map((b) => (
                        <span
                          key={b.batch.id}
                          className="surface-2 border-theme rounded-md border px-1.5 py-0.5 text-xs"
                        >
                          {b.batch.name}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="muted">Not placed</span>
                  ),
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
