import { useQuery } from '@tanstack/react-query';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Badge, Body, Card, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Lesson {
  id: string;
  title: string;
  type: 'VIDEO' | 'DOCUMENT' | 'TEXT';
  published: boolean;
  progress?: { completedAt: string | null } | null;
}
interface Content {
  course: { title: string };
  modules: { id: string; title: string; lessons: Lesson[] }[];
}

const ICON = { VIDEO: '▶', DOCUMENT: '📄', TEXT: '¶' } as const;

export default function CourseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({
    queryKey: ['course-content', id],
    queryFn: () => api.get<Content>(`/courses/${id}/content`),
  });
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Stack.Screen options={{ title: q.data?.course.title ?? 'Course' }} />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox message={errorMessage(q.error)} />
      ) : !q.data?.modules.length ? (
        <Empty text="No lessons published yet." />
      ) : (
        q.data.modules.map((m, i) => (
          <View key={m.id} style={{ gap: 8 }}>
            <Title>
              {i + 1}. {m.title}
            </Title>
            {m.lessons.map((l) => (
              <Card key={l.id} onPress={() => router.push(`/lesson/${l.id}`)}>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Body style={{ flex: 1 }}>
                    {l.progress?.completedAt ? '✓' : ICON[l.type]} {l.title}
                  </Body>
                  {!l.published ? <Badge label="draft" tone="warn" /> : null}
                </View>
              </Card>
            ))}
          </View>
        ))
      )}
    </Screen>
  );
}
