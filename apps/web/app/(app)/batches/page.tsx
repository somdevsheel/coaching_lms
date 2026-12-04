'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BATCH_STATUSES, PERMISSIONS } from '@cip/shared-types';
import { createBatchSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Table,
  FilterSelect,
  ProgressBar,
  SearchField,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { api, errorMessage, formatDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useList } from '@/lib/hooks';
import { can } from '@/lib/nav';
import type { BatchRow } from '@/lib/types';

function CreateBatch({ onDone }: { onDone: () => void }) {
  const f = useForm({
    code: '',
    name: '',
    courseId: '',
    academicSessionId: '',
    classroomId: '',
    startDate: '',
    endDate: '',
    capacity: '',
    status: 'PLANNED',
  });
  const courses = useOptions('/courses');
  const rooms = useOptions('/classrooms');
  const sessions = useOptions('/academic-sessions');
  return (
    <Card title="New batch" className="mb-6">
      <form
        className="grid gap-4 sm:grid-cols-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const v = f.values;
          f.submit(
            createBatchSchema,
            {
              code: v.code,
              name: v.name,
              courseId: v.courseId,
              academicSessionId: blank(v.academicSessionId),
              classroomId: blank(v.classroomId),
              startDate: v.startDate,
              endDate: blank(v.endDate),
              capacity: v.capacity ? Number(v.capacity) : undefined,
              status: v.status,
            },
            async (d) => {
              await api.post('/batches', d);
              f.reset();
              onDone();
            },
          );
        }}
      >
        {f.error && (
          <div className="sm:col-span-3">
            <ErrorState message={f.error} />
          </div>
        )}
        <Input label="Code" placeholder="JEE27-MOR-A" {...f.bind('code')} />
        <Input label="Name" placeholder="Morning batch A" {...f.bind('name')} />
        <Select
          label="Course"
          placeholder="Select course"
          options={courses.data ?? []}
          {...f.bind('courseId')}
        />
        <Select
          label="Academic session"
          placeholder="None"
          options={sessions.data ?? []}
          {...f.bind('academicSessionId')}
        />
        <Select
          label="Home classroom"
          placeholder="None"
          options={rooms.data ?? []}
          {...f.bind('classroomId')}
        />
        <Input label="Capacity" type="number" min={1} {...f.bind('capacity')} />
        <Input label="Start date" type="date" {...f.bind('startDate')} />
        <Input label="End date" type="date" {...f.bind('endDate')} />
        <Select
          label="Status"
          options={BATCH_STATUSES.map((s) => ({ value: s, label: s.toLowerCase() }))}
          {...f.bind('status')}
        />
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" loading={f.busy}>
            Create batch
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function BatchesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const list = useList<BatchRow>('/batches', { status: status || undefined });
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Batches"
        description="Academic groups of students within a course."
        actions={
          can(user, PERMISSIONS.BATCHES_CREATE) && (
            <Button onClick={() => setOpen(!open)}>
              <Icon name={open ? 'close' : 'plus'} size={16} />
              {open ? 'Close' : 'New batch'}
            </Button>
          )
        }
      />
      {open && (
        <CreateBatch
          onDone={() => {
            setOpen(false);
            qc.invalidateQueries({ queryKey: ['/batches'] });
          }}
        />
      )}
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.total} {list.data.total === 1 ? 'batch' : 'batches'}
            </span>
          ) : null
        }
      >
        <SearchField
          label="Search batches"
          className="w-full sm:w-80"
          placeholder="Search name or code"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
        <FilterSelect
          label="Status"
          className="w-40"
          placeholder="All statuses"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            list.setPage(1);
          }}
          options={BATCH_STATUSES.map((s) => ({
            value: s,
            label: s.charAt(0) + s.slice(1).toLowerCase(),
          }))}
        />
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState icon="layers" title="No batches found" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/batches/${r.id}`}
            columns={[
              {
                header: 'Batch',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block">{r.name}</span>
                    <span className="muted block font-mono text-xs font-normal">{r.code}</span>
                  </span>
                ),
              },
              { header: 'Course', cell: (r) => r.course.title },
              {
                header: 'Seats',
                cell: (r) => {
                  const pct = r.capacity ? (r._count.students / r.capacity) * 100 : 0;
                  return (
                    <span className="block w-28">
                      <span className="text-sm tabular-nums">
                        {r._count.students}
                        <span className="muted">{r.capacity ? ` / ${r.capacity}` : ''}</span>
                      </span>
                      {r.capacity ? (
                        <ProgressBar
                          value={pct}
                          tone={pct >= 100 ? 'red' : pct >= 85 ? 'amber' : 'blue'}
                          className="mt-1"
                          label="Seats filled"
                        />
                      ) : null}
                    </span>
                  );
                },
              },
              {
                header: 'Dates',
                cell: (r) => `${formatDate(r.startDate)} – ${formatDate(r.endDate)}`,
              },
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
