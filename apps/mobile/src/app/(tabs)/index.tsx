import { useQuery } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import {
  Badge,
  Body,
  Button,
  Card,
  Empty,
  ErrorBox,
  Loading,
  Screen,
  Title,
} from '../../components/ui';
import { api, errorMessage, formatTime, instituteDate } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { WEB_URL } from '../../lib/config';

interface SessionRow {
  id: string;
  startsAt: string;
  endsAt: string;
  mode: string;
  status: string;
  title: string | null;
  batch: { name: string };
  subject: { name: string } | null;
  classroom: { name: string } | null;
}

const liveWindow = (s: SessionRow) => {
  const now = Date.now();
  return (
    s.mode !== 'OFFLINE' &&
    s.status === 'SCHEDULED' &&
    now >= new Date(s.startsAt).getTime() - 15 * 60_000 &&
    now <= new Date(s.endsAt).getTime() + 30 * 60_000
  );
};

export default function Today() {
  const { user } = useAuth();
  const today = instituteDate();
  const q = useQuery({
    queryKey: ['today', today],
    queryFn: () =>
      api.get<SessionRow[]>('/timetable/me', {
        from: `${today}T00:00:00+05:30`,
        to: `${today}T23:59:59+05:30`,
      }),
    refetchInterval: 60_000,
  });
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Title>Hello, {user?.firstName}</Title>
      <Body muted>Today&apos;s classes</Body>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty text="No classes today." />
      ) : (
        q.data.map((s) => (
          <Card key={s.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Title>{s.subject?.name ?? s.title ?? 'Class'}</Title>
              <Badge
                label={s.status === 'CANCELLED' ? 'cancelled' : s.mode.toLowerCase()}
                tone={s.status === 'CANCELLED' ? 'danger' : 'brand'}
              />
            </View>
            <Body muted>
              {formatTime(s.startsAt)} – {formatTime(s.endsAt)} · {s.batch.name}
              {s.classroom ? ` · ${s.classroom.name}` : ''}
            </Body>
            {liveWindow(s) ? (
              // Live classes open in the browser (the native LiveKit SDK needs a custom dev build).
              <Button
                title="Open live class"
                onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/live/${s.id}`)}
              />
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
