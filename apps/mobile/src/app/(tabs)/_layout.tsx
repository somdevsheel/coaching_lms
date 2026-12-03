import { Tabs } from 'expo-router';
import { Text, type ColorValue } from 'react-native';
import { useTheme } from '../../components/ui';
import { useAuth } from '../../lib/auth';

function icon(glyph: string) {
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
  }
  return TabIcon;
}

export default function TabsLayout() {
  const { user } = useAuth();
  const t = useTheme();
  const student = user?.type === 'STUDENT';
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: t.brand,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: t.border },
        headerStyle: { backgroundColor: t.surface },
        headerTintColor: t.text,
        sceneStyle: { backgroundColor: t.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: icon('◷') }} />
      <Tabs.Screen name="courses" options={{ title: 'Courses', tabBarIcon: icon('▶') }} />
      <Tabs.Screen
        name="assignments"
        options={{ title: 'Tasks', tabBarIcon: icon('✎'), href: student ? undefined : null }}
      />
      <Tabs.Screen
        name="fees"
        options={{ title: 'Fees', tabBarIcon: icon('₹'), href: student ? undefined : null }}
      />
      <Tabs.Screen name="notifications" options={{ title: 'Alerts', tabBarIcon: icon('●') }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: icon('☺') }} />
    </Tabs>
  );
}
