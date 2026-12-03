'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Paginated } from '@cip/shared-types';
import { api } from './api';

/** Paginated, searchable list bound to an API endpoint. */
export function useList<T>(
  path: string,
  extra: Record<string, string | undefined> = {},
  pageSize = 20,
) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: [path, page, search, extra],
    queryFn: () => api.get<Paginated<T>>(path, { page, pageSize, search, ...extra }),
    placeholderData: keepPreviousData,
  });
  return {
    ...query,
    page,
    setPage,
    search,
    setSearch: (s: string) => {
      setSearch(s);
      setPage(1);
    },
    pageSize,
  };
}

export const fullName = (p?: { firstName?: string; lastName?: string } | null) =>
  p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : '—';
