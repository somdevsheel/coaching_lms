import type { Paginated } from '@cip/shared-types';

export function pageArgs(q: { page: number; pageSize: number }): { skip: number; take: number } {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function paginated<T>(
  items: T[],
  total: number,
  q: { page: number; pageSize: number },
): Paginated<T> {
  return { items, total, page: q.page, pageSize: q.pageSize };
}

/** Restrict user-supplied sort fields to an allow-list. */
export function orderBy<K extends string>(
  allowed: readonly K[],
  sortBy: string | undefined,
  sortOrder: 'asc' | 'desc',
  fallback: K,
): Record<K, 'asc' | 'desc'> {
  const field = (allowed as readonly string[]).includes(sortBy ?? '') ? (sortBy as K) : fallback;
  return { [field]: sortOrder } as Record<K, 'asc' | 'desc'>;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 150);
}
