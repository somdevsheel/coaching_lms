'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, ErrorState, Loading, Notice, PageHeader } from '@/components/ui';
import { VideoPlayer } from '@/components/video-player';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import type { SignedUrl } from '@/lib/types';
import { duration, type Recording } from '@/lib/recordings';

export default function RecordingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const key = `rec-pos:${id}`;
  // Read once: the player resumes from here and then keeps it up to date.
  const [startAt] = useState(() =>
    typeof window === 'undefined' ? 0 : Number(localStorage.getItem(key) ?? 0),
  );
  const q = useQuery({
    queryKey: ['recording', id],
    queryFn: () => api.get<Recording & { canManage: boolean }>(`/recordings/${id}`),
  });
  const getUrl = useCallback(() => api.get<SignedUrl>(`/recordings/${id}/playback`), [id]);
  const remove = useMutation({
    mutationFn: () => api.delete(`/recordings/${id}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['recordings'] });
      router.replace('/recordings');
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const r = q.data!;

  return (
    <>
      <Link
        href="/recordings"
        className="muted mb-4 inline-flex items-center gap-1.5 text-sm hover:text-[var(--text)]"
      >
        <Icon name="arrowRight" size={14} className="rotate-180" />
        All recordings
      </Link>
      <PageHeader
        title={r.title}
        description={`${r.batch.name}${r.teacher ? ` · ${r.teacher}` : ''} · ${formatDateTime(r.classStartsAt)}${r.durationSec ? ` · ${duration(r.durationSec)}` : ''}`}
        actions={
          r.canManage ? (
            <Button
              variant="secondary"
              loading={remove.isPending}
              onClick={() =>
                confirm('Delete this recording? Students will no longer be able to watch it.') &&
                remove.mutate()
              }
            >
              <Icon name="trash" size={16} />
              Delete
            </Button>
          ) : undefined
        }
      />
      {remove.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(remove.error)} />
        </div>
      )}
      {r.status !== 'READY' ? (
        <Notice tone="info">
          {r.status === 'FAILED'
            ? `This recording failed${r.error ? `: ${r.error}` : '.'}`
            : 'This recording is still being processed. It will be ready in a few minutes.'}
        </Notice>
      ) : (
        <section className="surface shadow-card overflow-hidden rounded-2xl border">
          <div className="bg-black">
            <VideoPlayer
              getUrl={getUrl}
              startAt={startAt}
              onProgress={(sec) => localStorage.setItem(key, String(Math.floor(sec)))}
            />
          </div>
          <p className="muted px-5 py-3 text-xs">
            Use the player controls to pause, rewind or change speed. Your position is saved on this
            device.
          </p>
        </section>
      )}
    </>
  );
}
