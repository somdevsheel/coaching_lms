'use client';

import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { Paginated } from '@cip/shared-types';
import { api } from '@/lib/api';

interface StudentOption {
  id: string;
  studentCode: string;
  user: { profile: { firstName: string; lastName: string } | null; email: string | null };
}

/** Accessible search-as-you-type student selector (staff only). */
export function StudentPicker({
  value,
  onChange,
  error,
}: {
  value: { id: string; label: string } | null;
  onChange: (v: { id: string; label: string } | null) => void;
  error?: string;
}) {
  const id = useId();
  const [term, setTerm] = useState('');
  const results = useQuery({
    queryKey: ['student-search', term],
    enabled: term.trim().length >= 2,
    queryFn: () => api.get<Paginated<StudentOption>>('/students', { search: term, pageSize: 8 }),
  });
  if (value)
    return (
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">Student</span>
        <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
          <span>{value.label}</span>
          <button
            type="button"
            className="text-brand-600 text-xs underline"
            onClick={() => onChange(null)}
          >
            Change
          </button>
        </div>
      </div>
    );
  return (
    <div className="relative space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        Student
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={Boolean(results.data?.items.length)}
        aria-controls={`${id}-list`}
        aria-invalid={Boolean(error)}
        placeholder="Search by name, code, email or phone"
        className="surface w-full rounded-lg border px-3 py-2 text-sm"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      {results.data && results.data.items.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="surface absolute z-20 mt-1 w-full rounded-lg border shadow-lg"
        >
          {results.data.items.map((s) => {
            const label = `${s.user.profile?.firstName ?? ''} ${s.user.profile?.lastName ?? ''} (${s.studentCode})`;
            return (
              <li key={s.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5"
                  onClick={() => {
                    onChange({ id: s.id, label });
                    setTerm('');
                  }}
                >
                  {label}
                  {s.user.email ? <span className="muted"> · {s.user.email}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
