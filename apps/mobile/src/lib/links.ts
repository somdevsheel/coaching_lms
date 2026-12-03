/**
 * Maps web paths carried by notifications to app routes. Paths the app does not implement
 * natively return null (the inbox entry is still visible).
 */
export function linkToRoute(link: string): string | null {
  if (link.startsWith('/my/assignments')) return '/assignments';
  if (link.startsWith('/my/fees') || link.startsWith('/receipts/')) return '/fees';
  if (link.startsWith('/my/exams')) return '/assignments';
  if (link.startsWith('/live/') || link.startsWith('/my/timetable')) return '/';
  const lesson = link.match(/^\/learn\/lesson\/([0-9a-f-]{36})$/);
  if (lesson) return `/lesson/${lesson[1]}`;
  const course = link.match(/^\/learn\/([0-9a-f-]{36})$/);
  if (course) return `/course/${course[1]}`;
  return null;
}
