'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui';
import { UploadButton } from '@/components/upload';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDuration, type CourseContent, type LessonRow, type MediaRow } from '@/lib/types';

const TYPE_ICON: Record<LessonRow['type'], string> = { VIDEO: '▶', DOCUMENT: '📄', TEXT: '¶' };

function MediaPicker({
  type,
  value,
  onChange,
}: {
  type: 'VIDEO' | 'DOCUMENT';
  value: string;
  onChange: (id: string) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['media', type],
    queryFn: () => api.get<MediaRow[]>('/media', type === 'VIDEO' ? { kind: 'VIDEO' } : {}),
    // Keep polling while a video is still transcoding.
    refetchInterval: (query) =>
      query.state.data?.some((m) => m.status === 'UPLOADED' || m.status === 'PROCESSING')
        ? 5000
        : false,
  });
  const options = (q.data ?? [])
    .filter((m) => (type === 'VIDEO' ? m.kind === 'VIDEO' : m.kind !== 'VIDEO'))
    .map((m) => ({
      value: m.id,
      label: `${m.originalName}${m.status === 'READY' ? (m.durationSec ? ` (${formatDuration(m.durationSec)})` : '') : ` — ${m.status.toLowerCase()}`}`,
    }));
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-64 flex-1">
        <Select
          label={type === 'VIDEO' ? 'Video' : 'File (PDF or image)'}
          placeholder={q.isLoading ? 'Loading…' : 'Choose from your library'}
          options={options}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      <UploadButton<MediaRow>
        path={type === 'VIDEO' ? '/media/videos' : '/media/documents'}
        accept={
          type === 'VIDEO'
            ? 'video/mp4,video/quicktime,video/webm'
            : 'application/pdf,image/png,image/jpeg,image/webp'
        }
        label="Upload new"
        onUploaded={async (m) => {
          await qc.invalidateQueries({ queryKey: ['media'] });
          onChange(m.id);
        }}
      />
    </div>
  );
}

function NewLesson({ moduleId, onDone }: { moduleId: string; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<LessonRow['type']>('VIDEO');
  const [mediaId, setMediaId] = useState('');
  const [body, setBody] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api.post(`/modules/${moduleId}/lessons`, {
        title,
        type,
        mediaId: type === 'TEXT' ? null : mediaId || null,
        body: type === 'TEXT' ? body : null,
      }),
    onSuccess: onDone,
  });
  const errs = fieldErrors(save.error);
  return (
    <form
      className="border-theme mt-3 space-y-3 rounded-lg border border-dashed p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {save.error && !Object.keys(errs).length && <ErrorState message={errorMessage(save.error)} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Input
          label="Lesson title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          error={errs.title}
          required
        />
        <Select
          label="Type"
          value={type}
          onChange={(e) => {
            setType(e.target.value as LessonRow['type']);
            setMediaId('');
          }}
          options={[
            { value: 'VIDEO', label: 'Video' },
            { value: 'DOCUMENT', label: 'Document' },
            { value: 'TEXT', label: 'Text / notes' },
          ]}
        />
      </div>
      {type === 'TEXT' ? (
        <Textarea
          label="Content"
          rows={8}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          error={errs.body}
        />
      ) : (
        <>
          <MediaPicker type={type} value={mediaId} onChange={setMediaId} />
          {errs.mediaId && <p className="text-xs text-red-600">{errs.mediaId}</p>}
        </>
      )}
      <p className="muted text-xs">
        Lessons are saved as drafts. Publish them when they are ready for students.
      </p>
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>
          Add lesson
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function CourseContentPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const qc = useQueryClient();
  const key = ['course-content', courseId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<CourseContent>(`/courses/${courseId}/content`),
  });
  const [adding, setAdding] = useState<string | null>(null);
  const [moduleTitle, setModuleTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: key });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const data = q.data!;
  const manage = data.canManage;
  const move = <T extends { id: string }>(list: T[], i: number, d: -1 | 1) => {
    const ids = list.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    return ids;
  };

  return (
    <>
      <PageHeader
        title={data.course.title}
        description={
          manage
            ? 'Organise the course into modules and lessons. Students only see published lessons.'
            : data.course.code
        }
      />
      {error && (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      )}
      {!data.modules.length && (
        <EmptyState
          title="No lessons yet"
          description={
            manage
              ? 'Start by adding a module, then add lessons to it.'
              : 'Your teachers have not published any lessons yet.'
          }
        />
      )}
      <div className="space-y-4">
        {data.modules.map((m, mi) => (
          <Card
            key={m.id}
            title={`${mi + 1}. ${m.title}`}
            actions={
              manage && (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    aria-label="Move module up"
                    disabled={mi === 0}
                    onClick={() =>
                      run(() =>
                        api.put(`/courses/${courseId}/modules/order`, {
                          ids: move(data.modules, mi, -1),
                        }),
                      )
                    }
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label="Move module down"
                    disabled={mi === data.modules.length - 1}
                    onClick={() =>
                      run(() =>
                        api.put(`/courses/${courseId}/modules/order`, {
                          ids: move(data.modules, mi, 1),
                        }),
                      )
                    }
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const t = prompt('Module title', m.title);
                      if (t?.trim())
                        void run(() => api.patch(`/modules/${m.id}`, { title: t.trim() }));
                    }}
                  >
                    Rename
                  </Button>
                  {!m.lessons.length && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        confirm('Delete this module?') && run(() => api.delete(`/modules/${m.id}`))
                      }
                    >
                      Delete
                    </Button>
                  )}
                </div>
              )
            }
          >
            {!m.lessons.length && <p className="muted text-sm">No lessons in this module.</p>}
            <ul className="divide-theme divide-y">
              {m.lessons.map((l, li) => (
                <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span aria-hidden className="w-5 text-center">
                    {l.progress?.completedAt ? '✓' : TYPE_ICON[l.type]}
                  </span>
                  <Link
                    href={`/learn/lesson/${l.id}`}
                    className="min-w-0 flex-1 truncate font-medium text-brand-600 hover:underline"
                  >
                    {l.title}
                  </Link>
                  {l.media?.durationSec ? (
                    <span className="muted text-xs">{formatDuration(l.media.durationSec)}</span>
                  ) : null}
                  {manage && l.media && l.media.status !== 'READY' && (
                    <Badge color={l.media.status === 'FAILED' ? 'red' : 'amber'}>
                      {l.media.status.toLowerCase()}
                    </Badge>
                  )}
                  {manage && (
                    <div className="flex items-center gap-1">
                      <Badge color={l.published ? 'green' : 'amber'}>
                        {l.published ? 'published' : 'draft'}
                      </Badge>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          run(() => api.patch(`/lessons/${l.id}`, { published: !l.published }))
                        }
                      >
                        {l.published ? 'Unpublish' : 'Publish'}
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label="Move lesson up"
                        disabled={li === 0}
                        onClick={() =>
                          run(() =>
                            api.put(`/modules/${m.id}/lessons/order`, {
                              ids: move(m.lessons, li, -1),
                            }),
                          )
                        }
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label="Move lesson down"
                        disabled={li === m.lessons.length - 1}
                        onClick={() =>
                          run(() =>
                            api.put(`/modules/${m.id}/lessons/order`, {
                              ids: move(m.lessons, li, 1),
                            }),
                          )
                        }
                      >
                        ↓
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          confirm(`Delete "${l.title}"? Student progress for it is removed too.`) &&
                          run(() => api.delete(`/lessons/${l.id}`))
                        }
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {manage &&
              (adding === m.id ? (
                <NewLesson
                  moduleId={m.id}
                  onDone={() => {
                    setAdding(null);
                    void qc.invalidateQueries({ queryKey: key });
                  }}
                />
              ) : (
                <Button variant="secondary" className="mt-3" onClick={() => setAdding(m.id)}>
                  + Add lesson
                </Button>
              ))}
          </Card>
        ))}
      </div>
      {manage && (
        <form
          className="mt-6 flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!moduleTitle.trim()) return;
            void run(async () => {
              await api.post(`/courses/${courseId}/modules`, { title: moduleTitle.trim() });
              setModuleTitle('');
            });
          }}
        >
          <div className="w-80">
            <Input
              label="New module"
              placeholder="e.g. Unit 1 — Atomic structure"
              value={moduleTitle}
              onChange={(e) => setModuleTitle(e.target.value)}
            />
          </div>
          <Button type="submit">Add module</Button>
        </form>
      )}
    </>
  );
}
