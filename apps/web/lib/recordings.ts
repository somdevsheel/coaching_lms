/** A live-class recording as returned by GET /recordings. */
export interface Recording {
  id: string;
  status: 'RECORDING' | 'PROCESSING' | 'READY' | 'FAILED';
  title: string;
  subject: string | null;
  batch: { id: string; code: string; name: string };
  teacher: string | null;
  classSessionId: string;
  classStartsAt: string;
  durationSec: number | null;
  error: string | null;
}

export function duration(sec: number | null): string {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}
