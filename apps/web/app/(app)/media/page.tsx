'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Table,
} from '@/components/ui';
import { openSigned, UploadButton } from '@/components/upload';
import { VideoPlayer } from '@/components/video-player';
import { api, errorMessage, formatDateTime } from '@/lib/api';
import { formatBytes, formatDuration, type MediaRow, type SignedUrl } from '@/lib/types';

const STATUS_COLOR = {
  READY: 'green',
  FAILED: 'red',
  UPLOADED: 'amber',
  PROCESSING: 'amber',
} as const;

export default function MediaLibraryPage() {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<MediaRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['media', 'all'],
    queryFn: () => api.get<MediaRow[]>('/media'),
    refetchInterval: (query) =>
      query.state.data?.some((m) => m.status === 'UPLOADED' || m.status === 'PROCESSING')
        ? 5000
        : false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['media'] });
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Media library"
        description="Videos are converted for streaming after upload (usually a few minutes). Files here can be attached to lessons."
        actions={
          <>
            <UploadButton<MediaRow>
              path="/media/videos"
              accept="video/mp4,video/quicktime,video/webm"
              label="Upload video"
              variant="primary"
              onUploaded={refresh}
            />
            <UploadButton<MediaRow>
              path="/media/documents"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              label="Upload PDF / image"
              onUploaded={refresh}
            />
          </>
        }
      />
      {error && (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      )}
      {preview && (
        <Card
          className="mb-6"
          title={preview.originalName}
          actions={
            <Button variant="ghost" onClick={() => setPreview(null)}>
              Close
            </Button>
          }
        >
          <VideoPlayer
            key={preview.id}
            getUrl={() => api.post<SignedUrl>(`/media/${preview.id}/preview`)}
          />
        </Card>
      )}
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} />
      ) : !q.data?.length ? (
        <EmptyState
          title="No uploads yet"
          description="Upload lecture videos and notes to use them in lessons."
        />
      ) : (
        <Table
          rows={q.data}
          rowKey={(m) => m.id}
          columns={[
            { header: 'Name', cell: (m) => <span className="font-medium">{m.originalName}</span> },
            { header: 'Type', cell: (m) => m.kind.toLowerCase() },
            {
              header: 'Status',
              cell: (m) => (
                <span title={m.error ?? undefined}>
                  <Badge color={STATUS_COLOR[m.status]}>
                    {m.status === 'UPLOADED' ? 'queued' : m.status.toLowerCase()}
                  </Badge>
                </span>
              ),
            },
            {
              header: 'Details',
              cell: (m) =>
                [
                  formatBytes(m.sizeBytes),
                  formatDuration(m.durationSec),
                  m.height ? `${m.height}p` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
            },
            { header: 'Uploaded', cell: (m) => formatDateTime(m.createdAt) },
            {
              header: '',
              className: 'text-right',
              cell: (m) => (
                <div className="flex justify-end gap-1">
                  {m.status === 'READY' &&
                    (m.kind === 'VIDEO' ? (
                      <Button variant="ghost" onClick={() => setPreview(m)}>
                        Preview
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          openSigned(() => api.post<SignedUrl>(`/media/${m.id}/preview`))
                        }
                      >
                        Open
                      </Button>
                    ))}
                  {m.status === 'FAILED' && (
                    <Button
                      variant="ghost"
                      onClick={() => act(() => api.post(`/media/${m.id}/retry`))}
                    >
                      Retry
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      confirm(`Delete ${m.originalName}?`) &&
                      act(() => api.delete(`/media/${m.id}`))
                    }
                  >
                    Delete
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}
    </>
  );
}
