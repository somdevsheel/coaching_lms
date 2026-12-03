'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorState, Loading, Notice, PageHeader } from '@/components/ui';
import { openSigned } from '@/components/upload';
import { VideoPlayer } from '@/components/video-player';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { LessonRow, SignedUrl } from '@/lib/types';

interface LessonDetail extends LessonRow {
  body: string | null;
  canManage: boolean;
  module: { courseId: string; title: string };
}

export default function LessonPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api.get<LessonDetail>(`/lessons/${id}`),
  });
  const student = user?.type === 'STUDENT';

  const progress = useMutation({
    mutationFn: (p: { positionSec: number; completed?: boolean }) =>
      api.put(`/lessons/${id}/progress`, p),
    onSuccess: (_d, p) => {
      if (p.completed) {
        void qc.invalidateQueries({ queryKey: ['lesson', id] });
        void qc.invalidateQueries({ queryKey: ['course-content'] });
        void qc.invalidateQueries({ queryKey: ['my-courses'] });
      }
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const l = q.data!;
  const done = Boolean(l.progress?.completedAt);
  const save = (positionSec: number, completed?: boolean) => {
    if (student) progress.mutate({ positionSec, completed });
  };

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/learn/${l.module.courseId}`} className="text-brand-600 hover:underline">
          ← {l.module.title}
        </Link>
      </p>
      <PageHeader
        title={l.title}
        actions={
          <>
            {l.canManage && (
              <Badge color={l.published ? 'green' : 'amber'}>
                {l.published ? 'published' : 'draft'}
              </Badge>
            )}
            {student && done && <Badge color="green">completed</Badge>}
          </>
        }
      />
      {l.type === 'VIDEO' &&
        (l.media?.status === 'READY' ? (
          <VideoPlayer
            getUrl={() => api.post<SignedUrl>(`/lessons/${id}/playback`)}
            startAt={l.progress?.positionSec ?? 0}
            onProgress={(sec) => save(sec)}
            onEnded={() => save(l.media?.durationSec ?? 0, true)}
          />
        ) : (
          <Notice tone="info">
            {l.media?.status === 'FAILED'
              ? 'This video could not be processed. Re-upload it from the media library.'
              : 'This video is still being processed. Check back in a few minutes.'}
          </Notice>
        ))}
      {l.type === 'DOCUMENT' && (
        <Card>
          <p className="mb-3 text-sm">{l.media?.originalName}</p>
          <Button
            onClick={() => {
              void openSigned(() => api.post<SignedUrl>(`/lessons/${id}/file-url`));
              save(0, true);
            }}
          >
            Open document
          </Button>
        </Card>
      )}
      {l.type === 'TEXT' && (
        <Card>
          {/* Rendered as plain text (never HTML), so lesson content cannot inject markup. */}
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{l.body}</div>
        </Card>
      )}
      {student && !done && l.type !== 'DOCUMENT' && (
        <Button
          className="mt-4"
          variant="secondary"
          loading={progress.isPending}
          onClick={() => save(l.progress?.positionSec ?? 0, true)}
        >
          Mark as complete
        </Button>
      )}
      {progress.error && <ErrorState message={errorMessage(progress.error)} />}
    </>
  );
}
