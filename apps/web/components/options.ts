'use client';

import { useQuery } from '@tanstack/react-query';
import type { Paginated } from '@cip/shared-types';
import { api } from '@/lib/api';

/** Option lists for selects. Large lists are capped at 100 entries; use search pages for more. */
export function useOptions(
  path: '/courses' | '/batches' | '/subjects' | '/teachers' | '/classrooms' | '/academic-sessions',
  query: Record<string, string> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: ['options', path, query],
    enabled,
    queryFn: async () => {
      const data = await api.get<Paginated<Record<string, unknown>> | Record<string, unknown>[]>(
        path,
        { pageSize: 100, ...query },
      );
      const items = Array.isArray(data) ? data : data.items;
      return items.map((i) => ({
        value: String(i.id),
        label: labelFor(path, i),
        raw: i,
      }));
    },
  });
}

function labelFor(path: string, i: Record<string, unknown>): string {
  switch (path) {
    case '/courses':
      return `${i.code} — ${i.title}`;
    case '/batches':
      return `${i.code} — ${i.name}`;
    case '/subjects':
      return `${i.code} — ${i.name}`;
    case '/teachers': {
      const p = (i.user as { profile?: { firstName: string; lastName: string } }).profile;
      return `${p?.firstName ?? ''} ${p?.lastName ?? ''} (${i.employeeCode})`;
    }
    default:
      return String(i.name);
  }
}
