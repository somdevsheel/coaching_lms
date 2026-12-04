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
import { Icon } from '@/components/icons';
import { relativeTime } from '@/lib/time';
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
          <Badge color="amber">Due {relativeTime(a.dueAt)}</Badge>
        )
      }
    >
      <p className="muted -mt-2 mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span>{a.subject?.name ?? 'General'}</span>
        <span>{a.batch.name}</span>
        <span>{a.maxMarks} marks</span>
        <span className="inline-flex items-center gap-1">
          <Icon name="clock" size={12} />
          Due {formatDateTime(a.dueAt)}
        </span>
      </p>
      <p className="whitespace-pre-wrap text-sm">{a.instructions}</p>
      {sub && !open && !!sub.attachments?.length && (
        <ul className="mt-3 space-y-1 text-sm">
          {sub.attachments.map(({ media }) => (
            <li key={media.id}>
              <Icon name="paperclip" size={14} className="muted mr-1.5 inline" />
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
        <p className="mt-3 flex gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <Icon name="checkCircle" size={16} className="mt-0.5 shrink-0" />
          <span>
            <span className="font-medium">Teacher feedback: </span>
            {sub.feedback}
          </span>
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
                  <Icon name="paperclip" size={14} className="muted" />
                  {f.originalName}
                  <Button
                    variant="ghost"
                    aria-label={`Remove ${f.originalName}`}
                    onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
                  >
                    <Icon name="close" size={14} />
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

type Tab = 'todo' | 'submitted' | 'graded';

const tabOf = (a: AssignmentRow): Tab =>
  a.mySubmission?.gradedAt ? 'graded' : a.mySubmission ? 'submitted' : 'todo';

export default function MyAssignmentsPage() {
  const q = useQuery({
    queryKey: ['my-assignments'],
    queryFn: () => api.get<AssignmentRow[]>('/assignments/me'),
  });
  const [tab, setTab] = useState<Tab>('todo');
  const all = q.data ?? [];
  const count = (t: Tab) => all.filter((a) => tabOf(a) === t).length;
  const shown = all
    .filter((a) => tabOf(a) === tab)
    .sort((a, b) =>
      tab === 'todo' ? a.dueAt.localeCompare(b.dueAt) : b.dueAt.localeCompare(a.dueAt),
    );
  const tabs: { key: Tab; label: string }[] = [
    { key: 'todo', label: 'To do' },
    { key: 'submitted', label: 'Submitted' },
    { key: 'graded', label: 'Graded' },
  ];
  return (
    <>
      <PageHeader
        eyebrow="My space"
        title="Assignments"
        description="Homework from your teachers. Submit text or attach a PDF or photo."
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !all.length ? (
        <EmptyState
          icon="pencil"
          title="No assignments yet"
          description="Assignments from your batches will appear here."
        />
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Assignments"
            className="border-theme mb-5 flex gap-1 border-b"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition ${tab === t.key ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'muted border-transparent hover:text-[var(--text)]'}`}
              >
                {t.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${tab === t.key ? 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200' : 'surface-2'}`}
                >
                  {count(t.key)}
                </span>
              </button>
            ))}
          </div>
          {!shown.length ? (
            <EmptyState
              icon={tab === 'todo' ? 'checkCircle' : 'inbox'}
              title={tab === 'todo' ? 'All caught up' : 'Nothing here yet'}
              description={tab === 'todo' ? 'You have no pending assignments.' : undefined}
            />
          ) : (
            <div className="space-y-4">
              {shown.map((a) => (
                <AssignmentCard key={a.id} a={a} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
