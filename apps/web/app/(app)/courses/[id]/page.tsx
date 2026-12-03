'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { Button, Card, ErrorState, Loading, PageHeader, StatusBadge } from '@/components/ui';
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
      <PageHeader
        title={c.title}
        description={`${c.code} · ${formatInr(c.priceInPaise)}${c.durationWeeks ? ` · ${c.durationWeeks} weeks` : ''}`}
        actions={
          <>
            <StatusBadge status={c.status} />
            <Link
              href={`/learn/${c.id}`}
              className="rounded-lg border px-3.5 py-2 text-sm font-medium hover:bg-black/5"
            >
              Lessons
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
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="About">
          <p className="whitespace-pre-line text-sm">{c.description || 'No description.'}</p>
          <p className="muted mt-3 text-sm">
            {c._count.batches} batches · {c._count.enrollments} enrolments
          </p>
        </Card>
        <Card title="Subjects">
          <ul className="text-sm">
            {c.subjects.map((s) => (
              <li key={s.subject.id}>
                {s.subject.name} <span className="muted">({s.subject.code})</span>
              </li>
            ))}
            {!c.subjects.length && <li className="muted">None</li>}
          </ul>
        </Card>
        <Card title="Teachers" className="lg:col-span-2">
          {can(user, PERMISSIONS.TEACHERS_ASSIGN) && teachers.data ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                {teachers.data.map((t) => (
                  <label key={t.value} className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={current.includes(t.value)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...current, t.value]
                            : current.filter((x) => x !== t.value),
                        )
                      }
                    />
                    {t.label}
                  </label>
                ))}
              </div>
              {selected && (
                <Button loading={assign.isPending} onClick={() => assign.mutate(current)}>
                  Save teachers
                </Button>
              )}
              {assign.error && <ErrorState message={errorMessage(assign.error)} />}
            </div>
          ) : (
            <ul className="text-sm">
              {c.teachers.map((t) => (
                <li key={t.teacher.id}>{fullName(t.teacher.user.profile)}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
