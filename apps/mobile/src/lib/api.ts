import { ApiClient, ApiError } from '@cip/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { API_URL } from './config';

const REFRESH_KEY = 'cip.refreshToken';
let onExpired: (() => void) | undefined;

/**
 * The refresh token lives in the OS keystore (Keychain / Android Keystore via SecureStore); the
 * short-lived access token only in memory.
 */
export const api = new ApiClient({
  baseUrl: API_URL,
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  getRefreshToken: () => SecureStore.getItemAsync(REFRESH_KEY),
  setRefreshToken: async (token) => {
    if (token) await SecureStore.setItemAsync(REFRESH_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
  onSessionExpired: () => onExpired?.(),
});

export function setOnSessionExpired(fn: () => void) {
  onExpired = fn;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error)
    return /network|fetch/i.test(err.message)
      ? 'Cannot reach the server. Check your connection.'
      : err.message;
  return 'Something went wrong';
}

export { ApiError };

const TZ = 'Asia/Kolkata';
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: TZ,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
export const formatTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );
export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: TZ, dateStyle: 'medium' }).format(new Date(iso));
export const formatInr = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);
/** Today's date (YYYY-MM-DD) in the institute time zone. */
export const instituteDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(
    new Date(Date.now() + offsetDays * 86400_000),
  );
