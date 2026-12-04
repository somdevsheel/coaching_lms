'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import {
  Avatar,
  BackLink,
  Button,
  Card,
  ErrorState,
  Loading,
  PageHeader,
  Person,
  Stat,
  StatusBadge,
  hashIndex,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { useOptions } from '@/components/options';
import { api, errorMessage, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface Course {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  durationWeeks: number | null;
  priceInPaise: number;
  status: string;
  subjects: { subject: { id: string; name: string; code: string } }[];
  teachers: {
    teacher: {
      id: string;
      employeeCode: string;
      user: { profile: { firstName: string; lastName: string } };
    };
  }[];
  _count: { batches: number; enrollments: number };
}

const SUBJECT_TONES = [
  'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
  'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
  'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
];

export default function CourseDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['course', id],
    queryFn: () => api.get<Course>(`/courses/${id}`),
  });
  const teachers = useOptions('/teachers', {}, can(user, PERMISSIONS.TEACHERS_ASSIGN));
  const [selected, setSelected] = useState<string[] | null>(null);
  const status = useMutation({
    mutationFn: (s: string) => api.patch(`/courses/${id}/status`, { status: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });
  const assign = useMutation({
    mutationFn: (ids: string[]) => api.put(`/courses/${id}/teachers`, { teacherIds: ids }),
    onSuccess: () => {
      setSelected(null);
      qc.invalidateQueries({ queryKey: ['course', id] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const c = q.data!;
  const current = selected ?? c.teachers.map((t) => t.teacher.id);

  return (
    <>
      <BackLink href="/courses">All courses</BackLink>
      <PageHeader
        eyebrow={c.code}
        title={c.title}
        description={c.category ?? undefined}
        actions={
          <>
            <StatusBadge status={c.status} />
            <Link href={`/learn/${c.id}`}>
              <Button variant="secondary">
                <Icon name="book" size={16} />
                Lessons
              </Button>
            </Link>
            {can(user, PERMISSIONS.COURSES_PUBLISH) && c.status !== 'PUBLISHED' && (
              <Button loading={status.isPending} onClick={() => status.mutate('PUBLISHED')}>
                Publish
              </Button>
            )}
            {can(user, PERMISSIONS.COURSES_UPDATE) && c.status === 'PUBLISHED' && (
              <Button
                variant="secondary"
                loading={status.isPending}
                onClick={() => status.mutate('DRAFT')}
              >
                Unpublish
              </Button>
            )}
            {can(user, PERMISSIONS.COURSES_UPDATE) && c.status !== 'ARCHIVED' && (
              <Button
                variant="secondary"
                onClick={() => confirm('Archive this course?') && status.mutate('ARCHIVED')}
              >
                Archive
              </Button>
            )}
          </>
        }
      />
      {status.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(status.error)} />
        </div>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Fee" icon="wallet" tone="green" value={formatInr(c.priceInPaise)} />
        <Stat
          label="Duration"
          icon="clock"
          tone="violet"
          value={c.durationWeeks ? `${c.durationWeeks} weeks` : '—'}
        />
        <Stat label="Batches" icon="layers" value={c._count.batches} />
        <Stat label="Enrolments" icon="graduation" tone="amber" value={c._count.enrollments} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="About" icon="fileText">
          <p className="whitespace-pre-line text-sm leading-relaxed">
            {c.description || <span className="muted">No description yet.</span>}
          </p>
        </Card>
        <Card title="Subjects" icon="tag" description={`${c.subjects.length} in this course`}>
          {c.subjects.length ? (
            <ul className="flex flex-wrap gap-2">
              {c.subjects.map((s) => (
                <li
                  key={s.subject.id}
                  className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium ${SUBJECT_TONES[hashIndex(s.subject.name, SUBJECT_TONES.length)]}`}
                >
                  {s.subject.name}
                  <span className="font-mono text-[11px] opacity-70">{s.subject.code}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm">No subjects linked.</p>
          )}
        </Card>
        <Card
          title="Teachers"
          icon="presentation"
          description="Teachers assigned to the course can manage its lessons."
          className="lg:col-span-2"
        >
          {can(user, PERMISSIONS.TEACHERS_ASSIGN) && teachers.data ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                {teachers.data.map((t) => {
                  const on = current.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setSelected(
                          on ? current.filter((x) => x !== t.value) : [...current, t.value],
                        )
                      }
                      className={`inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition ${on ? 'border-brand-400 bg-brand-50 font-medium text-brand-800 dark:border-brand-600 dark:bg-brand-500/15 dark:text-brand-100' : 'border-theme surface hover:border-slate-300'}`}
                    >
                      <Avatar name={t.label.replace(/\s*\(.*\)$/, '')} size="sm" />
                      {t.label}
                      {on && <Icon name="check" size={14} />}
                    </button>
                  );
                })}
              </div>
              {selected && (
                <Button loading={assign.isPending} onClick={() => assign.mutate(current)}>
                  Save teachers
                </Button>
              )}
              {assign.error && <ErrorState message={errorMessage(assign.error)} />}
            </div>
          ) : (
            <ul className="flex flex-wrap gap-4 text-sm">
              {c.teachers.map((t) => (
                <li key={t.teacher.id}>
                  <Person name={fullName(t.teacher.user.profile)} sub={t.teacher.employeeCode} />
                </li>
              ))}
              {!c.teachers.length && <li className="muted">No teachers assigned.</li>}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
