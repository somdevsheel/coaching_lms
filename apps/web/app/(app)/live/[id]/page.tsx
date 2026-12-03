'use client';

import '@livekit/components-styles';
import { LiveKitRoom, VideoConference } from '@livekit/components-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, Card, ErrorState, Loading, Notice, PageHeader } from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';

interface LiveStatus {
  id: string;
  title: string;
  batch: { name: string };
  startsAt: string;
  endsAt: string;
  mode: string;
  status: string;
  role: 'host' | 'student';
  configured: boolean;
  live: boolean;
  canJoin: boolean;
  liveEndedAt: string | null;
}

interface JoinInfo {
  url: string;
  token: string;
  role: 'host' | 'student';
}

export default function LiveClassPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [session, setSession] = useState<JoinInfo | null>(null);
  const q = useQuery({
    queryKey: ['live', id],
    queryFn: () => api.get<LiveStatus>(`/live/sessions/${id}`),
    // Students waiting for the teacher see the Join button appear without reloading.
    refetchInterval: (query) => (session || query.state.data?.live ? false : 10_000),
  });
  const join = useMutation({
    mutationFn: () => api.post<JoinInfo>(`/live/sessions/${id}/join`),
    onSuccess: setSession,
  });
  const end = useMutation({
    mutationFn: () => api.post(`/live/sessions/${id}/end`),
    onSuccess: async () => {
      setSession(null);
      await qc.invalidateQueries({ queryKey: ['live', id] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const s = q.data!;
  const host = s.role === 'host';

  if (session)
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">{s.title}</h1>
            <p className="muted text-sm">{s.batch.name}</p>
          </div>
          {host && (
            <Button
              variant="danger"
              loading={end.isPending}
              onClick={() => confirm('End the class for everyone?') && end.mutate()}
            >
              End class for all
            </Button>
          )}
        </div>
        {end.error && <ErrorState message={errorMessage(end.error)} />}
        <div data-lk-theme="default" className="h-[75vh] overflow-hidden rounded-xl">
          <LiveKitRoom
            serverUrl={session.url}
            token={session.token}
            connect
            video={host}
            audio={host}
            onDisconnected={() => {
              setSession(null);
              void qc.invalidateQueries({ queryKey: ['live', id] });
            }}
            onError={(err) => alert(err.message)}
          >
            <VideoConference />
          </LiveKitRoom>
        </div>
        {!host && (
          <p className="muted text-xs">
            You are joining as a listener. Use the chat to ask questions.
          </p>
        )}
      </div>
    );

  return (
    <>
      <PageHeader
        title={s.title}
        description={`${s.batch.name} · ${formatDateTime(s.startsAt)} – ${formatDateTime(s.endsAt, { hour: 'numeric', minute: '2-digit' })}`}
        actions={s.live ? <Badge color="red">live</Badge> : undefined}
      />
      <Card>
        {!s.configured ? (
          <Notice tone="info">
            Live classes are not set up for this institute yet. Ask an administrator to configure
            LiveKit.
          </Notice>
        ) : s.mode === 'OFFLINE' ? (
          <Notice tone="info">This is an in-person class.</Notice>
        ) : s.liveEndedAt ? (
          <Notice tone="info">This class has ended.</Notice>
        ) : s.canJoin ? (
          <div className="space-y-3">
            <p className="text-sm">
              {host
                ? 'Starting the class notifies your students and opens the room for them.'
                : 'Your teacher has started the class.'}
            </p>
            <p className="muted text-xs">
              Your browser will ask for permission to use the camera and microphone
              {host ? '' : ' (students join with them off)'}.
            </p>
            <div className="flex gap-2">
              <Button loading={join.isPending} onClick={() => join.mutate()}>
                {host ? (s.live ? 'Rejoin class' : 'Start class') : 'Join class'}
              </Button>
              <Button variant="ghost" onClick={() => router.back()}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <Notice tone="info">
            {host
              ? 'You can start the class from 15 minutes before its scheduled time.'
              : 'The class has not started yet. This page updates automatically when your teacher starts it.'}
          </Notice>
        )}
        {join.error && (
          <div className="mt-3">
            <ErrorState message={errorMessage(join.error)} />
          </div>
        )}
      </Card>
    </>
  );
}
