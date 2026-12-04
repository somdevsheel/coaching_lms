'use client';

import { useQueryClient } from '@tanstack/react-query';
import { createSubjectSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Pagination,
  Table,
  hashIndex,
} from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { api, errorMessage } from '@/lib/api';
import { useList } from '@/lib/hooks';

interface SubjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  _count: { teachers: number; courses: number };
}

const SUBJECT_TONES = [
  'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200',
  'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
];

export default function SubjectsPage() {
  const qc = useQueryClient();
  const list = useList<SubjectRow>('/subjects');
  const f = useForm({ code: '', name: '', description: '' });
  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Subjects"
        description="Subjects are shared by courses, teachers and the timetable."
      />
      <Card title="Add subject" icon="tag" className="mb-6">
        <form
          className="grid items-start gap-4 sm:grid-cols-[160px_1fr_2fr_auto]"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            f.submit(
              createSubjectSchema,
              {
                code: f.values.code,
                name: f.values.name,
                description: blank(f.values.description),
              },
              async (d) => {
                await api.post('/subjects', d);
                f.reset();
                qc.invalidateQueries({ queryKey: ['/subjects'] });
              },
            );
          }}
        >
          <Input label="Code" placeholder="PHY" {...f.bind('code')} />
          <Input label="Name" placeholder="Physics" {...f.bind('name')} />
          <Input label="Description" {...f.bind('description')} />
          <Button type="submit" className="sm:mt-7" loading={f.busy}>
            Add
          </Button>
          {f.error && (
            <div className="sm:col-span-4">
              <ErrorState message={f.error} />
            </div>
          )}
        </form>
      </Card>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState
          icon="tag"
          title="No subjects yet"
          description="Add a subject above to use it in courses and the timetable."
        />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              {
                header: 'Subject',
                cell: (r) => (
                  <span className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${SUBJECT_TONES[hashIndex(r.name, SUBJECT_TONES.length)]}`}
                    >
                      {r.code.slice(0, 3)}
                    </span>
                    <span className="leading-tight">
                      <span className="block font-medium">{r.name}</span>
                      <span className="muted block font-mono text-xs">{r.code}</span>
                    </span>
                  </span>
                ),
              },
              { header: 'Courses', cell: (r) => r._count.courses },
              { header: 'Teachers', cell: (r) => r._count.teachers },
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
