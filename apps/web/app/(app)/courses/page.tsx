'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { createCourseSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Pagination,
  StatusBadge,
  Table,
  Textarea,
} from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { api, errorMessage, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useList } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface CourseRow {
  id: string;
  code: string;
  title: string;
  category: string | null;
  priceInPaise: number;
  status: string;
  _count: { batches: number; enrollments: number };
}

export default function CoursesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useList<CourseRow>('/courses');
  const subjects = useOptions('/subjects');
  const [open, setOpen] = useState(false);
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const f = useForm({
    code: '',
    title: '',
    category: '',
    durationWeeks: '',
    priceRupees: '',
    description: '',
  });

  return (
    <>
      <PageHeader
        title="Courses"
        actions={
          can(user, PERMISSIONS.COURSES_CREATE) && (
            <Button onClick={() => setOpen(!open)}>{open ? 'Close' : 'New course'}</Button>
          )
        }
      />
      {open && (
        <Card title="New course" className="mb-6">
          <form
            className="grid gap-4 sm:grid-cols-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const v = f.values;
              const price = v.priceRupees ? Math.round(Number(v.priceRupees) * 100) : 0;
              f.submit(
                createCourseSchema,
                {
                  code: v.code,
                  title: v.title,
                  category: blank(v.category),
                  durationWeeks: v.durationWeeks ? Number(v.durationWeeks) : undefined,
                  priceInPaise: price,
                  description: blank(v.description),
                  subjectIds,
                },
                async (d) => {
                  await api.post('/courses', d);
                  f.reset();
                  setSubjectIds([]);
                  setOpen(false);
                  qc.invalidateQueries({ queryKey: ['/courses'] });
                },
              );
            }}
          >
            {f.error && (
              <div className="sm:col-span-2">
                <ErrorState message={f.error} />
              </div>
            )}
            <Input label="Code" placeholder="JEE-2027" {...f.bind('code')} />
            <Input label="Title" {...f.bind('title')} />
            <Input label="Category" placeholder="Engineering entrance" {...f.bind('category')} />
            <Input label="Duration (weeks)" type="number" min={1} {...f.bind('durationWeeks')} />
            <Input
              label="Fee (₹)"
              type="number"
              min={0}
              step="0.01"
              {...f.bind('priceRupees')}
              error={f.errors.priceInPaise}
            />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Subjects</legend>
              <div className="flex flex-wrap gap-2">
                {(subjects.data ?? []).map((s) => (
                  <label key={s.value} className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={subjectIds.includes(s.value)}
                      onChange={(e) =>
                        setSubjectIds(
                          e.target.checked
                            ? [...subjectIds, s.value]
                            : subjectIds.filter((x) => x !== s.value),
                        )
                      }
                    />
                    {s.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="sm:col-span-2">
              <Textarea label="Description" rows={3} {...f.bind('description')} />
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" loading={f.busy}>
                Create course
              </Button>
            </div>
          </form>
        </Card>
      )}
      <div className="mb-4 max-w-md">
        <Input
          label="Search"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
      </div>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState title="No courses yet" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/courses/${r.id}`}
            columns={[
              { header: 'Title', cell: (r) => r.title },
              { header: 'Code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { header: 'Category', cell: (r) => r.category ?? '—' },
              { header: 'Fee', cell: (r) => formatInr(r.priceInPaise) },
              { header: 'Batches', cell: (r) => r._count.batches },
              { header: 'Enrolled', cell: (r) => r._count.enrollments },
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
