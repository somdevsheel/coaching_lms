import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Body, Card, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface MyCourse {
  id: string;
  code: string;
  title: string;
  lessons: number;
  completed?: number;
}

export default function Courses() {
  const q = useQuery({
    queryKey: ['my-courses'],
    queryFn: () => api.get<MyCourse[]>('/my/courses'),
  });
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty text="No courses yet." />
      ) : (
        q.data.map((c) => (
          <Card key={c.id} onPress={() => router.push(`/course/${c.id}`)}>
            <Body muted>{c.code}</Body>
            <Title>{c.title}</Title>
            <Body muted>
              {c.lessons} lesson{c.lessons === 1 ? '' : 's'}
              {c.completed !== undefined && c.lessons
                ? ` · ${Math.round((c.completed / c.lessons) * 100)}% complete`
                : ''}
            </Body>
          </Card>
        ))
      )}
    </Screen>
  );
}
