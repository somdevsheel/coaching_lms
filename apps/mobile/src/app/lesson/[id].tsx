import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEvent } from 'expo';
import { Stack, useLocalSearchParams } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useEffectEvent } from 'react';
import { Body, Button, Card, ErrorBox, Loading, Screen } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';

interface Lesson {
  id: string;
  title: string;
  type: 'VIDEO' | 'DOCUMENT' | 'TEXT';
  body: string | null;
  media: { status: string; originalName: string; durationSec: number | null } | null;
  progress: { positionSec: number; completedAt: string | null } | null;
}
interface Signed {
  url: string;
}

/** HLS playback with the signed URL; progress is saved every ~15 s and on completion. */
function LessonVideo({
  lesson,
  onProgress,
}: {
  lesson: Lesson;
  onProgress: (sec: number, done?: boolean) => void;
}) {
  const url = useQuery({
    queryKey: ['playback', lesson.id],
    queryFn: () => api.post<Signed>(`/lessons/${lesson.id}/playback`),
    staleTime: 60 * 60_000,
  });
  const player = useVideoPlayer(url.data?.url ?? null, (p) => {
    p.timeUpdateEventInterval = 15;
    const start = lesson.progress?.positionSec ?? 0;
    if (start > 0) p.currentTime = start;
  });
  const status = useEvent(player, 'statusChange', { status: player.status });
  const report = useEffectEvent((sec: number, done?: boolean) => onProgress(sec, done));
  useEffect(() => {
    const time = player.addListener('timeUpdate', ({ currentTime }) =>
      report(Math.floor(currentTime)),
    );
    const end = player.addListener('playToEnd', () => report(lesson.media?.durationSec ?? 0, true));
    return () => {
      time.remove();
      end.remove();
    };
  }, [player, lesson.media?.durationSec]);

  if (url.error) return <ErrorBox message={errorMessage(url.error)} />;
  if (!url.data) return <Loading />;
  return (
    <>
      <VideoView
        player={player}
        style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }}
        nativeControls
        allowsPictureInPicture
      />
      {status.status === 'error' ? (
        <ErrorBox
          message="Playback failed. Pull to refresh and try again."
          onRetry={() => url.refetch()}
        />
      ) : null}
    </>
  );
}

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const student = user?.type === 'STUDENT';
  const q = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api.get<Lesson>(`/lessons/${id}`),
  });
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
  const save = (positionSec: number, completed?: boolean) => {
    if (student) progress.mutate({ positionSec, completed });
  };

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox message={errorMessage(q.error)} />;
  const l = q.data!;
  return (
    <Screen>
      <Stack.Screen options={{ title: l.title }} />
      {l.type === 'VIDEO' &&
        (l.media?.status === 'READY' ? (
          <LessonVideo lesson={l} onProgress={save} />
        ) : (
          <Body muted>This video is still being processed.</Body>
        ))}
      {l.type === 'DOCUMENT' ? (
        <Card>
          <Body>{l.media?.originalName}</Body>
          <Button
            title="Open document"
            onPress={async () => {
              try {
                const { url } = await api.post<Signed>(`/lessons/${id}/file-url`);
                await WebBrowser.openBrowserAsync(url);
                save(0, true);
              } catch (err) {
                alert(errorMessage(err));
              }
            }}
          />
        </Card>
      ) : null}
      {l.type === 'TEXT' ? (
        <Card>
          <Body>{l.body}</Body>
        </Card>
      ) : null}
      {student && !l.progress?.completedAt && l.type !== 'DOCUMENT' ? (
        <Button
          title="Mark as complete"
          variant="secondary"
          loading={progress.isPending}
          onPress={() => save(l.progress?.positionSec ?? 0, true)}
        />
      ) : null}
      {student && l.progress?.completedAt ? <Body muted>✓ Completed</Body> : null}
    </Screen>
  );
}
