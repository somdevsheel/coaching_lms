'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createAssignmentSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  FilterSelect,
  Select,
  StatusBadge,
  Table,
  Textarea,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { relativeTime } from '@/lib/time';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { localToIso, type AssignmentRow } from '@/lib/types';

export default function AssignmentsPage() {
  const qc = useQueryClient();
  const [batchId, setBatchId] = useState('');
  const [creating, setCreating] = useState(false);
  const batches = useOptions('/batches');
  const list = useQuery({
    queryKey: ['assignments', batchId],
    queryFn: () => api.get<AssignmentRow[]>('/assignments', { batchId: batchId || undefined }),
  });
  const f = useForm({
    batchId: '',
    subjectId: '',
    title: '',
    instructions: '',
    dueAt: '',
    maxMarks: '10',
    allowLate: '',
  });
  const subjects = useOptions('/subjects');

  return (
    <>
      <PageHeader
        eyebrow="Teaching"
        title="Assignments"
        description="Create homework for your batches and grade submissions."
        actions={
          <Button onClick={() => setCreating((c) => !c)}>
            <Icon name={creating ? 'close' : 'plus'} size={16} />
            {creating ? 'Close' : 'New assignment'}
          </Button>
        }
      />
      {creating && (
        <Card title="New assignment" className="mb-6">
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void f.submit(
                createAssignmentSchema,
                {
                  batchId: f.values.batchId,
                  subjectId: blank(f.values.subjectId),
                  title: f.values.title,
                  instructions: f.values.instructions,
                  dueAt: localToIso(f.values.dueAt),
                  maxMarks: Number(f.values.maxMarks),
                  allowLate: f.values.allowLate === 'yes',
                },
                async (data) => {
                  await api.post('/assignments', data);
                  f.reset();
                  setCreating(false);
                  await qc.invalidateQueries({ queryKey: ['assignments'] });
                },
              );
            }}
          >
            {f.error && (
              <div className="md:col-span-2">
                <ErrorState message={f.error} />
              </div>
            )}
            <Select
              label="Batch"
              placeholder="Choose…"
              options={batches.data ?? []}
              {...f.bind('batchId')}
            />
            <Select
              label="Subject (optional)"
              placeholder="—"
              options={subjects.data ?? []}
              {...f.bind('subjectId')}
            />
            <Input label="Title" {...f.bind('title')} />
            <Input label="Due (IST)" type="datetime-local" {...f.bind('dueAt')} />
            <Input label="Maximum marks" type="number" min={1} {...f.bind('maxMarks')} />
            <Select
              label="Late submissions"
              options={[
                { value: '', label: 'Not accepted' },
                { value: 'yes', label: 'Accepted (marked late)' },
              ]}
              {...f.bind('allowLate')}
            />
            <div className="md:col-span-2">
              <Textarea label="Instructions" rows={5} {...f.bind('instructions')} />
            </div>
            <div>
              <Button type="submit" loading={f.busy}>
                Save as draft
              </Button>
            </div>
          </form>
        </Card>
      )}
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.length} {list.data.length === 1 ? 'assignment' : 'assignments'}
            </span>
          ) : null
        }
      >
        <FilterSelect
          label="Batch"
          className="w-60"
          placeholder="All my batches"
          options={batches.data ?? []}
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
        />
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.length ? (
        <EmptyState
          icon="pencil"
          title="No assignments yet"
          description="Create homework for a batch; students are notified when you publish it."
        />
      ) : (
        <Table
          rows={list.data}
          rowKey={(r) => r.id}
          rowHref={(r) => `/assignments/${r.id}`}
          columns={[
            {
              header: 'Assignment',
              cell: (r) => (
                <span className="leading-tight">
                  <span className="block">{r.title}</span>
                  <span className="muted block text-xs font-normal">
                    {r.subject?.name ?? 'General'} · {r.maxMarks} marks
                  </span>
                </span>
              ),
            },
            { header: 'Batch', cell: (r) => r.batch.name },
            {
              header: 'Due',
              cell: (r) => {
                const past = new Date(r.dueAt).getTime() < Date.now();
                return (
                  <span className="leading-tight">
                    <span className="block">{formatDateTime(r.dueAt)}</span>
                    <span
                      className={`block text-xs ${past ? 'muted' : 'text-amber-700 dark:text-amber-400'}`}
                    >
                      {past
                        ? r.allowLate
                          ? 'Past due · late allowed'
                          : 'Past due'
                        : `Due ${relativeTime(r.dueAt)}`}
                    </span>
                  </span>
                );
              },
            },
            {
              header: 'Submissions',
              cell: (r) => (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Icon name="inbox" size={14} className="muted" />
                  {r._count?.submissions ?? 0}
                </span>
              ),
            },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
      <p className="muted mt-4 text-sm">
        Students see published assignments under <Link href="/my/assignments">Assignments</Link> in
        their portal.
      </p>
    </>
  );
}
