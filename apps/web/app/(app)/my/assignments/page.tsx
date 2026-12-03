'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Textarea,
} from '@/components/ui';
import { openSigned, UploadButton } from '@/components/upload';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import type { AssignmentRow, MediaRow, SignedUrl } from '@/lib/types';

type Attachment = { id: string; originalName: string };

function AssignmentCard({ a }: { a: AssignmentRow }) {
  const qc = useQueryClient();
  const sub = a.mySubmission;
  const [text, setText] = useState(sub?.text ?? '');
  const [files, setFiles] = useState<Attachment[]>(sub?.attachments?.map((x) => x.media) ?? []);
  const [open, setOpen] = useState(false);
  const overdue = new Date(a.dueAt).getTime() < Date.now();
  const canSubmit = a.status === 'PUBLISHED' && !sub?.gradedAt && (!overdue || a.allowLate);
  const save = useMutation({
    mutationFn: () =>
      api.put(`/assignments/${a.id}/submission`, {
        text: text.trim() || undefined,
        attachmentIds: files.map((f) => f.id),
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['my-assignments'] });
    },
  });
  return (
    <Card
      title={a.title}
      actions={
        sub?.gradedAt ? (
          <Badge color="green">
            {Number(sub.marks)}/{a.maxMarks}
          </Badge>
        ) : sub ? (
          <Badge color="blue">submitted{sub.late ? ' late' : ''}</Badge>
        ) : overdue ? (
          <Badge color="red">overdue</Badge>
        ) : (
          <Badge color="amber">
            due{' '}
            {formatDateTime(a.dueAt, {
              day: 'numeric',
              month: 'short',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </Badge>
        )
      }
    >
      <p className="muted mb-2 text-xs">
        {a.batch.name}
        {a.subject ? ` · ${a.subject.name}` : ''} · {a.maxMarks} marks · due{' '}
        {formatDateTime(a.dueAt)}
      </p>
      <p className="whitespace-pre-wrap text-sm">{a.instructions}</p>
      {sub && !open && !!sub.attachments?.length && (
        <ul className="mt-3 space-y-1 text-sm">
          {sub.attachments.map(({ media }) => (
            <li key={media.id}>
              📎{' '}
              <button
                className="text-brand-600 hover:underline"
                onClick={() =>
                  openSigned(() =>
                    api.post<SignedUrl>(
                      `/assignments/${a.id}/submissions/${sub.id}/attachments/${media.id}/url`,
                    ),
                  )
                }
              >
                {media.originalName}
              </button>
            </li>
          ))}
        </ul>
      )}
      {sub?.feedback && (
        <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-900 dark:bg-green-950/40 dark:text-green-200">
          Feedback: {sub.feedback}
        </p>
      )}
      {canSubmit && !open && (
        <Button
          className="mt-3"
          variant={sub ? 'secondary' : 'primary'}
          onClick={() => setOpen(true)}
        >
          {sub ? 'Edit submission' : 'Submit'}
        </Button>
      )}
      {open && (
        <div className="mt-3 space-y-2">
          {save.error && <ErrorState message={errorMessage(save.error)} />}
          <Textarea
            label="Your answer"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {files.length > 0 && (
            <ul className="space-y-1 text-sm">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-2">
                  📎 {f.originalName}
                  <Button
                    variant="ghost"
                    aria-label={`Remove ${f.originalName}`}
                    onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
                  >
                    ✕
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {files.length < 5 && (
            <UploadButton<MediaRow>
              path={`/assignments/${a.id}/attachments`}
              accept="application/pdf,image/png,image/jpeg,image/webp"
              label="Attach PDF or photo"
              onUploaded={(m) => setFiles([...files, { id: m.id, originalName: m.originalName }])}
            />
          )}
          <div className="flex gap-2">
            <Button
              loading={save.isPending}
              disabled={!text.trim() && !files.length}
              onClick={() => save.mutate()}
            >
              {overdue ? 'Submit late' : 'Submit'}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export default function MyAssignmentsPage() {
  const q = useQuery({
    queryKey: ['my-assignments'],
    queryFn: () => api.get<AssignmentRow[]>('/assignments/me'),
  });
  return (
    <>
      <PageHeader title="Assignments" />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} />
      ) : !q.data?.length ? (
        <EmptyState title="No assignments yet" />
      ) : (
        <div className="space-y-4">
          {q.data.map((a) => (
            <AssignmentCard key={a.id} a={a} />
          ))}
        </div>
      )}
    </>
  );
}
