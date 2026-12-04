/** "in 3 days", "2 hours ago", "in 15 minutes" – coarse, for hints next to exact dates. */
export function relativeTime(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000],
  ];
  for (const [unit, ms] of units)
    if (abs >= ms || unit === 'minute') return rtf.format(Math.round(diff / ms), unit);
  return '';
}
