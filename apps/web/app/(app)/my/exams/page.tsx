'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Badge, EmptyState, ErrorState, Loading, PageHeader, Table } from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import type { ExamRow } from '@/lib/types';

type MyExam = ExamRow & {
  myAttempt: { status: string; submittedAt: string | null; score: number | null } | null;
};

const linkCls =
  'rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700';

function ActionCell({ e }: { e: MyExam }) {
  const now = Date.now();
  const open = now >= new Date(e.startsAt).getTime() && now < new Date(e.endsAt).getTime();
  if (e.status === 'RESULTS_PUBLISHED')
    return (
      <Link className={linkCls} href={`/my/exams/${e.id}/result`}>
        View result
      </Link>
    );
  if (e.mode === 'OFFLINE') return <Badge>offline</Badge>;
  if (e.myAttempt?.status === 'IN_PROGRESS' && open)
    return (
      <Link className={linkCls} href={`/my/exams/${e.id}`}>
        Continue
      </Link>
    );
  if (e.myAttempt && e.myAttempt.status !== 'IN_PROGRESS')
    return <Badge color="blue">submitted</Badge>;
  if (open)
    return (
      <Link className={linkCls} href={`/my/exams/${e.id}`}>
        Start
      </Link>
    );
  return now < new Date(e.startsAt).getTime() ? (
    <Badge color="amber">upcoming</Badge>
  ) : (
    <Badge color="red">missed</Badge>
  );
}

export default function MyExamsPage() {
  const q = useQuery({ queryKey: ['my-exams'], queryFn: () => api.get<MyExam[]>('/exams/me') });
  return (
    <>
      <PageHeader
        title="Exams"
        description="Times shown in IST. Online tests save your answers as you go."
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} />
      ) : !q.data?.length ? (
        <EmptyState title="No exams scheduled" />
      ) : (
        <Table
          rows={q.data}
          rowKey={(r) => r.id}
          columns={[
            { header: 'Exam', cell: (r) => <span className="font-medium">{r.title}</span> },
            { header: 'Subject', cell: (r) => r.subject?.name ?? '—' },
            { header: 'Opens', cell: (r) => formatDateTime(r.startsAt) },
            { header: 'Closes', cell: (r) => formatDateTime(r.endsAt) },
            {
              header: 'Duration',
              cell: (r) => (r.durationMinutes ? `${r.durationMinutes} min` : '—'),
            },
            { header: '', cell: (r) => <ActionCell e={r} /> },
          ]}
        />
      )}
    </>
  );
}
