'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createExamSchema } from '@cip/validation';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Select,
  StatusBadge,
  Table,
  Textarea,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { localToIso, type ExamRow } from '@/lib/types';

export default function ExamsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const batches = useOptions('/batches');
  const subjects = useOptions('/subjects');
  const list = useQuery({ queryKey: ['exams'], queryFn: () => api.get<ExamRow[]>('/exams') });
  const f = useForm({
    batchId: '',
    subjectId: '',
    title: '',
    instructions: '',
    mode: 'ONLINE',
    startsAt: '',
    endsAt: '',
    durationMinutes: '60',
    maxMarks: '',
    passMarks: '',
  });
  const online = f.values.mode === 'ONLINE';

  return (
    <>
      <PageHeader
        eyebrow="Teaching"
        title="Exams"
        description="Online tests are timed and auto-graded; offline exams record marks."
        actions={
          <Button onClick={() => setCreating((c) => !c)}>
            <Icon name={creating ? 'close' : 'plus'} size={16} />
            {creating ? 'Close' : 'New exam'}
          </Button>
        }
      />
      {creating && (
        <Card title="New exam" className="mb-6">
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void f.submit(
                createExamSchema,
                {
                  batchId: f.values.batchId,
                  subjectId: blank(f.values.subjectId),
                  title: f.values.title,
                  instructions: blank(f.values.instructions),
                  mode: f.values.mode,
                  startsAt: localToIso(f.values.startsAt),
                  endsAt: localToIso(f.values.endsAt),
                  durationMinutes: online ? Number(f.values.durationMinutes) : undefined,
                  maxMarks: online ? undefined : Number(f.values.maxMarks) || undefined,
                  passMarks: f.values.passMarks ? Number(f.values.passMarks) : undefined,
                },
                async (data) => {
                  const exam = await api.post<ExamRow>('/exams', data);
                  await qc.invalidateQueries({ queryKey: ['exams'] });
                  router.push(`/exams/${exam.id}`);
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
            <Select
              label="Mode"
              options={[
                { value: 'ONLINE', label: 'Online test (auto-graded)' },
                { value: 'OFFLINE', label: 'Offline / paper exam' },
              ]}
              {...f.bind('mode')}
            />
            <Input label="Window opens (IST)" type="datetime-local" {...f.bind('startsAt')} />
            <Input label="Window closes (IST)" type="datetime-local" {...f.bind('endsAt')} />
            {online ? (
              <Input
                label="Duration (minutes)"
                type="number"
                min={1}
                {...f.bind('durationMinutes')}
              />
            ) : (
              <Input label="Maximum marks" type="number" min={1} {...f.bind('maxMarks')} />
            )}
            <Input label="Pass marks (optional)" type="number" min={0} {...f.bind('passMarks')} />
            <div className="md:col-span-2">
              <Textarea label="Instructions (optional)" rows={3} {...f.bind('instructions')} />
            </div>
            <div>
              <Button type="submit" loading={f.busy}>
                Create draft
              </Button>
            </div>
          </form>
        </Card>
      )}
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.length ? (
        <EmptyState
          icon="clipboard"
          title="No exams yet"
          description="Create an online test with auto-graded questions, or an offline exam to record marks."
        />
      ) : (
        <Table
          rows={list.data}
          rowKey={(r) => r.id}
          rowHref={(r) => `/exams/${r.id}`}
          columns={[
            {
              header: 'Exam',
              cell: (r) => (
                <span className="leading-tight">
                  <span className="block">{r.title}</span>
                  <span className="muted block text-xs font-normal">
                    {r.subject?.name ?? 'General'} · {Number(r.maxMarks)} marks
                    {r.durationMinutes ? ` · ${r.durationMinutes} min` : ''}
                  </span>
                </span>
              ),
            },
            { header: 'Batch', cell: (r) => r.batch.name },
            {
              header: 'Mode',
              cell: (r) => (
                <Badge color={r.mode === 'ONLINE' ? 'blue' : 'gray'}>
                  <Icon
                    name={r.mode === 'ONLINE' ? 'monitor' : 'fileText'}
                    size={12}
                    className="mr-1"
                  />
                  {r.mode.toLowerCase()}
                </Badge>
              ),
            },
            {
              header: 'Window',
              cell: (r) => (
                <span className="leading-tight">
                  <span className="block">{formatDateTime(r.startsAt)}</span>
                  <span className="muted block text-xs">
                    to{' '}
                    {formatDateTime(r.endsAt, {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                </span>
              ),
            },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}
    </>
  );
}
