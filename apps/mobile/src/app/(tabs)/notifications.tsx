import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Body, Button, Card, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { api, errorMessage, formatDateTime } from '../../lib/api';
import { linkToRoute } from '../../lib/links';

interface Inbox {
  unread: number;
  items: {
    id: string;
    title: string;
    body: string;
    link: string | null;
    readAt: string | null;
    createdAt: string;
  }[];
}

export default function Notifications() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<Inbox>('/notifications'),
    refetchInterval: 60_000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      {q.data?.unread ? (
        <Button
          title={`Mark all ${q.data.unread} as read`}
          variant="secondary"
          onPress={() => api.post('/notifications/read', {}).then(refresh)}
        />
      ) : null}
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox message={errorMessage(q.error)} />
      ) : !q.data?.items.length ? (
        <Empty text="You're all caught up." />
      ) : (
        q.data.items.map((n) => {
          const route = n.link ? linkToRoute(n.link) : null;
          return (
            <Card
              key={n.id}
              onPress={() => {
                if (!n.readAt) void api.post('/notifications/read', { ids: [n.id] }).then(refresh);
                if (route) router.push(route as never);
              }}
            >
              <Title>{(n.readAt ? '' : '● ') + n.title}</Title>
              <Body>{n.body}</Body>
              <Body muted>{formatDateTime(n.createdAt)}</Body>
            </Card>
          );
        })
      )}
    </Screen>
  );
}
