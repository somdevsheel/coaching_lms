'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Institute branding from the public profile endpoint (no hard-coded name). */
export function InstituteName() {
  const { data } = useQuery({
    queryKey: ['institute-profile'],
    queryFn: () => api.get<{ name: string } | null>('/institute/profile'),
    staleTime: 600_000,
  });
  return <>{data?.name ?? 'Institute Portal'}</>;
}
