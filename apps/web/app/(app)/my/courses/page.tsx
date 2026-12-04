'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, Loading, PageHeader, ProgressBar } from '@/components/ui';
import { Icon } from '@/components/icons';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface MyCourse {
  id: string;
  code: string;
  title: string;
  status: string;
  lessons: number;
  completed?: number;
}

export default function MyCoursesPage() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['my-courses'],
    queryFn: () => api.get<MyCourse[]>('/my/courses'),
  });
  const student = user?.type === 'STUDENT';
  return (
    <>
      <PageHeader
        eyebrow="My space"
        title="My courses"
        description={
          student
            ? 'Lessons from the courses you are enrolled in.'
            : 'Courses you teach. Open one to add lessons.'
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState
          icon="book"
          title="No courses yet"
          description={
            student
              ? 'You will see courses here once you are enrolled.'
              : 'You will see courses here once you are assigned to one.'
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.map((c) => {
            const pct =
              c.lessons && c.completed !== undefined
                ? Math.round((c.completed / c.lessons) * 100)
                : null;
            return (
              <Link
                key={c.id}
                href={`/learn/${c.id}`}
                className="surface shadow-card group flex flex-col overflow-hidden rounded-2xl border transition hover:-translate-y-0.5 hover:border-brand-300 dark:hover:border-brand-700"
              >
                <div className="brand-gradient relative flex h-28 items-end p-4 text-white">
                  <div className="bg-dots absolute inset-0 opacity-30" aria-hidden />
                  <span className="relative rounded-md bg-white/15 px-2 py-0.5 font-mono text-xs ring-1 ring-white/25">
                    {c.code}
                  </span>
                  <span className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 transition group-hover:scale-105">
                    <Icon name="book" size={20} />
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="font-semibold leading-snug">{c.title}</p>
                  <p className="muted mt-1 text-sm">
                    {c.lessons} lesson{c.lessons === 1 ? '' : 's'}
                    {c.completed !== undefined && ` · ${c.completed} completed`}
                  </p>
                  <div className="mt-auto pt-4">
                    {pct !== null ? (
                      <div className="flex items-center gap-3">
                        <ProgressBar
                          value={pct}
                          tone={pct === 100 ? 'green' : 'blue'}
                          label="Course progress"
                        />
                        <span className="text-xs font-semibold tabular-nums">{pct}%</span>
                      </div>
                    ) : null}
                    <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-600 dark:text-brand-400">
                      {student
                        ? pct === 100
                          ? 'Review course'
                          : pct
                            ? 'Continue learning'
                            : 'Start learning'
                        : 'Manage lessons'}
                      <Icon
                        name="arrowRight"
                        size={14}
                        className="transition group-hover:translate-x-0.5"
                      />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
