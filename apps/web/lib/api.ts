'use client';

import { ApiClient, ApiError } from '@cip/api-client';

export const api = new ApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
  platform: 'web',
  onSessionExpired: () => {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
  },
});

export { ApiError };

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error)
    return err.message.includes('fetch')
      ? 'Cannot reach the server. Check your connection.'
      : err.message;
  return 'Something went wrong';
}

export function fieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiError ? err.fieldErrors : {};
}

/** Formats paise as Indian rupees. */
export function formatInr(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** Displays times in the institute time zone so every user sees the same schedule. */
export const INSTITUTE_TZ = 'Asia/Kolkata';
export function formatDateTime(
  iso: string,
  opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: INSTITUTE_TZ, ...opts }).format(
    new Date(iso),
  );
}
export function formatDate(iso: string | null | undefined): string {
  return iso
    ? new Intl.DateTimeFormat('en-IN', { timeZone: INSTITUTE_TZ, dateStyle: 'medium' }).format(
        new Date(iso),
      )
    : '—';
}

/** Calendar date (YYYY-MM-DD) in the institute time zone, offset by N days from today. */
export function instituteDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: INSTITUTE_TZ }).format(d);
}

/** ISO range covering whole institute-local days, for timetable queries. (IST has no DST.) */
export function dayRange(fromDate: string, toDate: string): { from: string; to: string } {
  return { from: `${fromDate}T00:00:00+05:30`, to: `${toDate}T23:59:59+05:30` };
}

/** Institute-local calendar date (YYYY-MM-DD) of an instant. */
export function instituteDayOf(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: INSTITUTE_TZ }).format(new Date(iso));
}
