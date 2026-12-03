'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Card, EmptyState, ErrorState, Loading, PageHeader, Stat } from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';

interface Mine {
  summary: {
    total: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    percentage: number | null;
  };
  records: {
    sessionId: string;
    startsAt: string;
    batch: { name: string };
    subject: { name: string } | null;
    status: string;
    note: string | null;
  }[];
}

const COLOR: Record<string, 'green' | 'red' | 'amber' | 'gray'> = {
  PRESENT: 'green',
  ABSENT: 'red',
  LATE: 'amber',
  EXCUSED: 'gray',
};

export default function MyAttendancePage() {
  const q = useQuery({
    queryKey: ['my-attendance'],
    queryFn: () => api.get<Mine>('/attendance/me'),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const { summary: s, records } = q.data!;
  return (
    <>
      <PageHeader
        title="My attendance"
        description="Late counts as attended; excused classes are not counted."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Attendance" value={s.percentage === null ? '—' : `${s.percentage}%`} />
        <Stat label="Present" value={s.present + s.late} />
        <Stat label="Absent" value={s.absent} />
        <Stat label="Excused" value={s.excused} />
      </div>
      <Card title="History">
        {records.length === 0 ? (
          <EmptyState title="No attendance recorded yet" />
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {records.map((r) => (
              <li
                key={r.sessionId}
                className="flex items-center justify-between gap-2 py-2 text-sm"
              >
                <span>
                  {formatDateTime(r.startsAt)} · {r.subject?.name ?? 'Class'}{' '}
                  <span className="muted">· {r.batch.name}</span>
                </span>
                <Badge color={COLOR[r.status]}>{r.status.toLowerCase()}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
