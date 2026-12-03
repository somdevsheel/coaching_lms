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
} from '@/components/ui';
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
        title="Batches"
        description="Academic groups of students within a course."
        actions={
          can(user, PERMISSIONS.BATCHES_CREATE) && (
            <Button onClick={() => setOpen(!open)}>{open ? 'Close' : 'New batch'}</Button>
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
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px]">
        <Input
          label="Search"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
        <Select
          label="Status"
          placeholder="All"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            list.setPage(1);
          }}
          options={BATCH_STATUSES.map((s) => ({ value: s, label: s.toLowerCase() }))}
        />
      </div>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState title="No batches found" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/batches/${r.id}`}
            columns={[
              { header: 'Batch', cell: (r) => r.name },
              { header: 'Code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { header: 'Course', cell: (r) => r.course.title },
              {
                header: 'Students',
                cell: (r) => `${r._count.students}${r.capacity ? ` / ${r.capacity}` : ''}`,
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
