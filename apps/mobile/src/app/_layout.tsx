import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { Redirect, Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Loading, useTheme } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { linkToRoute } from '../lib/links';

function Gate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const t = useTheme();

  // Tapping a push notification opens the matching screen.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      const link = (res.notification.request.content.data as { link?: string } | undefined)?.link;
      const route = link ? linkToRoute(link) : null;
      if (route) router.push(route as never);
    });
    return () => sub.remove();
  }, []);

  if (loading) return <Loading />;
  const onLogin = segments[0] === 'login';
  if (!user && !onLogin) return <Redirect href="/login" />;
  if (user && onLogin) return <Redirect href="/" />;
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.surface },
          headerTintColor: t.text,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="course/[id]" options={{ title: 'Course' }} />
        <Stack.Screen name="lesson/[id]" options={{ title: 'Lesson' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </QueryClientProvider>
  );
}
