'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  StatusBadge,
} from '@/components/ui';
import { openSigned } from '@/components/upload';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import type { AssignmentRow, SignedUrl, SubmissionRow } from '@/lib/types';

interface SubmissionsView {
  assignment: AssignmentRow;
  rows: {
    studentId: string;
    studentCode: string;
    firstName: string;
    lastName: string;
    submission: SubmissionRow | null;
  }[];
}

function GradeForm({
  assignmentId,
  sub,
  max,
}: {
  assignmentId: string;
  sub: SubmissionRow;
  max: number;
}) {
  const qc = useQueryClient();
  const [marks, setMarks] = useState(sub.marks ?? '');
  const [feedback, setFeedback] = useState(sub.feedback ?? '');
  const m = useMutation({
    mutationFn: () =>
      api.patch(`/assignments/${assignmentId}/submissions/${sub.id}/grade`, {
        marks: Number(marks),
        feedback: feedback || undefined,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['submissions', assignmentId] }),
  });
  return (
    <form
      className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <Input
        label={`Marks / ${max}`}
        type="number"
        min={0}
        max={max}
        step="0.5"
        value={marks}
        onChange={(e) => setMarks(e.target.value)}
      />
      <Input label="Feedback" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      <Button type="submit" loading={m.isPending} disabled={marks === ''}>
        {sub.gradedAt ? 'Update' : 'Grade'}
      </Button>
      {m.error && <p className="text-xs text-red-600 sm:col-span-3">{errorMessage(m.error)}</p>}
    </form>
  );
}

export default function AssignmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['submissions', id],
    queryFn: () => api.get<SubmissionsView>(`/assignments/${id}/submissions`),
  });
  const status = useMutation({
    mutationFn: (action: 'publish' | 'close') => api.post(`/assignments/${id}/${action}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['submissions', id] }),
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const { assignment: a, rows } = q.data!;
  const submitted = rows.filter((r) => r.submission).length;

  return (
    <>
      <PageHeader
        title={a.title}
        description={`${a.batch.name}${a.subject ? ` · ${a.subject.name}` : ''} · due ${formatDateTime(a.dueAt)} · ${a.maxMarks} marks`}
        actions={
          <>
            <StatusBadge status={a.status} />
            {a.status === 'DRAFT' && (
              <Button loading={status.isPending} onClick={() => status.mutate('publish')}>
                Publish to students
              </Button>
            )}
            {a.status === 'PUBLISHED' && (
              <Button
                variant="secondary"
                loading={status.isPending}
                onClick={() => status.mutate('close')}
              >
                Close submissions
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
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Instructions">
          <p className="whitespace-pre-wrap text-sm">{a.instructions}</p>
        </Card>
        <Card title={`Submissions (${submitted}/${rows.length})`} className="lg:col-span-2">
          <ul className="divide-y divide-[var(--border)]">
            {rows.map((r) => (
              <li key={r.studentId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    {r.firstName} {r.lastName}{' '}
                    <span className="muted text-xs">{r.studentCode}</span>
                  </p>
                  {r.submission ? (
                    <div className="flex gap-2">
                      {r.submission.late && <Badge color="amber">late</Badge>}
                      {r.submission.gradedAt ? (
                        <Badge color="green">
                          {r.submission.marks}/{a.maxMarks}
                        </Badge>
                      ) : (
                        <Badge color="blue">to grade</Badge>
                      )}
                    </div>
                  ) : (
                    <Badge>not submitted</Badge>
                  )}
                </div>
                {r.submission && (
                  <>
                    <p className="muted mt-1 text-xs">
                      Submitted {formatDateTime(r.submission.submittedAt)}
                    </p>
                    {r.submission.text && (
                      <p className="mt-2 whitespace-pre-wrap rounded-lg bg-black/[0.03] p-3 text-sm dark:bg-white/[0.04]">
                        {r.submission.text}
                      </p>
                    )}
                    {r.submission.attachments?.map(({ media }) => (
                      <button
                        key={media.id}
                        className="mr-3 mt-2 text-sm text-brand-600 hover:underline"
                        onClick={() =>
                          openSigned(() =>
                            api.post<SignedUrl>(
                              `/assignments/${id}/submissions/${r.submission!.id}/attachments/${media.id}/url`,
                            ),
                          )
                        }
                      >
                        📎 {media.originalName}
                      </button>
                    ))}
                    <GradeForm assignmentId={id} sub={r.submission} max={a.maxMarks} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
