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
  SearchField,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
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
        eyebrow="Academics"
        title="Courses"
        description="Programmes you offer, their fees, batches and enrolments."
        actions={
          can(user, PERMISSIONS.COURSES_CREATE) && (
            <Button onClick={() => setOpen(!open)}>
              <Icon name={open ? 'close' : 'plus'} size={16} />
              {open ? 'Close' : 'New course'}
            </Button>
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
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.total} {list.data.total === 1 ? 'course' : 'courses'}
            </span>
          ) : null
        }
      >
        <SearchField
          label="Search courses"
          className="w-full sm:w-80"
          placeholder="Search title or code"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState icon="book" title="No courses found" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/courses/${r.id}`}
            columns={[
              {
                header: 'Course',
                cell: (r) => (
                  <span className="flex items-center gap-3">
                    <span className="brand-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white">
                      <Icon name="book" size={16} />
                    </span>
                    <span className="leading-tight">
                      <span className="block">{r.title}</span>
                      <span className="muted block font-mono text-xs font-normal">{r.code}</span>
                    </span>
                  </span>
                ),
              },
              { header: 'Category', cell: (r) => r.category ?? '—' },
              {
                header: 'Fee',
                cell: (r) => <span className="tabular-nums">{formatInr(r.priceInPaise)}</span>,
              },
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
