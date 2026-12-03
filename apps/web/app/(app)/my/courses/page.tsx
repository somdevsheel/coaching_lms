'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, Loading, PageHeader } from '@/components/ui';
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
          title="No courses yet"
          description={
            student
              ? 'You will see courses here once you are enrolled.'
              : 'You will see courses here once you are assigned to one.'
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.map((c) => {
            const pct =
              c.lessons && c.completed !== undefined
                ? Math.round((c.completed / c.lessons) * 100)
                : null;
            return (
              <Link
                key={c.id}
                href={`/learn/${c.id}`}
                className="surface block rounded-xl border p-5 transition hover:shadow-sm"
              >
                <p className="muted text-xs">{c.code}</p>
                <p className="mt-1 font-semibold">{c.title}</p>
                <p className="muted mt-2 text-sm">
                  {c.lessons} lesson{c.lessons === 1 ? '' : 's'}
                  {pct !== null && ` · ${pct}% complete`}
                </p>
                {pct !== null && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded bg-black/10" aria-hidden>
                    <div className="h-full bg-green-600" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
