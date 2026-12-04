'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  BackLink,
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
import { Icon, type IconName } from '@/components/icons';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDuration, type CourseContent, type LessonRow, type MediaRow } from '@/lib/types';

const TYPE_ICON: Record<LessonRow['type'], IconName> = {
  VIDEO: 'play',
  DOCUMENT: 'fileText',
  TEXT: 'book',
};
const TYPE_LABEL: Record<LessonRow['type'], string> = {
  VIDEO: 'Video',
  DOCUMENT: 'Document',
  TEXT: 'Notes',
};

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
  const lessons = data.modules.flatMap((m) => m.lessons);
  const totalLessons = lessons.length;
  const done = lessons.filter((l) => l.progress?.completedAt).length;
  const pct = totalLessons ? Math.round((done / totalLessons) * 100) : 0;
  const totalSec = lessons.reduce((n, l) => n + (l.media?.durationSec ?? 0), 0);
  const next = lessons.find((l) => !l.progress?.completedAt);
  const move = <T extends { id: string }>(list: T[], i: number, d: -1 | 1) => {
    const ids = list.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    return ids;
  };

  return (
    <>
      <BackLink href="/my/courses">My courses</BackLink>
      {manage ? (
        <PageHeader
          eyebrow={data.course.code}
          title={data.course.title}
          description="Organise the course into modules and lessons. Students only see published lessons."
        />
      ) : (
        <section className="brand-gradient relative mb-6 overflow-hidden rounded-2xl p-6 text-white shadow-card sm:p-8">
          <div className="bg-dots absolute inset-0 opacity-30" aria-hidden />
          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/75">
                {data.course.code}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
                {data.course.title}
              </h1>
              <p className="mt-2 text-sm text-white/80">
                {data.modules.length} {data.modules.length === 1 ? 'module' : 'modules'} ·{' '}
                {totalLessons} {totalLessons === 1 ? 'lesson' : 'lessons'}
                {totalSec ? ` · ${formatDuration(totalSec)} of video` : ''}
              </p>
              <div className="mt-4 flex max-w-sm items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/25">
                  <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-sm font-semibold tabular-nums">{pct}%</span>
              </div>
            </div>
            {next ? (
              <Link
                href={`/learn/lesson/${next.id}`}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-brand-700 shadow-sm transition hover:bg-brand-50"
              >
                <Icon name="play" size={18} />
                {done ? 'Continue' : 'Start course'}
                <span className="max-w-48 truncate font-normal text-brand-600/80">
                  · {next.title}
                </span>
              </Link>
            ) : totalLessons ? (
              <span className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold">
                <Icon name="checkCircle" size={18} />
                Course complete
              </span>
            ) : null}
          </div>
        </section>
      )}
      {error && (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      )}
      {!data.modules.length && (
        <EmptyState
          icon="book"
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
            title={
              <span>
                <span className="muted mr-2 text-xs font-semibold uppercase tracking-wider">
                  Module {mi + 1}
                </span>
                {m.title}
              </span>
            }
            description={
              manage
                ? `${m.lessons.length} ${m.lessons.length === 1 ? 'lesson' : 'lessons'}`
                : `${m.lessons.filter((l) => l.progress?.completedAt).length} of ${m.lessons.length} done`
            }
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
                    <Icon name="chevronDown" size={16} className="rotate-180" />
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
                    <Icon name="chevronDown" size={16} />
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
            <ul className="-mx-2 space-y-0.5">
              {m.lessons.map((l, li) => {
                const complete = !!l.progress?.completedAt;
                const upNext = !manage && next?.id === l.id;
                return (
                  <li
                    key={l.id}
                    className={`flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-[var(--surface-2)] ${upNext ? 'bg-brand-50/60 dark:bg-brand-500/10' : ''}`}
                  >
                    <span
                      aria-hidden
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        complete
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'surface-2 border-theme muted border'
                      }`}
                    >
                      <Icon name={complete ? 'check' : TYPE_ICON[l.type]} size={16} />
                    </span>
                    <Link href={`/learn/lesson/${l.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium hover:text-brand-600">
                        {l.title}
                      </span>
                      <span className="muted block text-xs">
                        {TYPE_LABEL[l.type]}
                        {l.media?.durationSec ? ` · ${formatDuration(l.media.durationSec)}` : ''}
                        {complete ? ' · Completed' : ''}
                      </span>
                    </Link>
                    {upNext && <Badge color="blue">Up next</Badge>}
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
                          <Icon name="chevronDown" size={16} className="rotate-180" />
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
                          <Icon name="chevronDown" size={16} />
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            confirm(
                              `Delete "${l.title}"? Student progress for it is removed too.`,
                            ) && run(() => api.delete(`/lessons/${l.id}`))
                          }
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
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
                  <Icon name="plus" size={16} />
                  Add lesson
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
