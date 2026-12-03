import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

let registered: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Asks for permission and registers this device's Expo push token with the API. Needs a physical
 * device and an EAS project id (set by `eas init`); otherwise it quietly does nothing — the in-app
 * inbox still works.
 */
export async function registerForPush(): Promise<void> {
  try {
    if (!Device.isDevice) return;
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;
    if (Platform.OS === 'android')
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: AndroidImportance.DEFAULT,
      });
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/notifications/push-tokens', { token, platform: Platform.OS });
    registered = token;
  } catch {
    // Push is optional; the app works without it.
  }
}

export async function unregisterPush(): Promise<void> {
  if (!registered) return;
  await api.delete('/notifications/push-tokens', { token: registered }).catch(() => undefined);
  registered = null;
}
