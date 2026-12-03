'use client';

import { useState } from 'react';
import type { z } from '@cip/validation';
import { errorMessage, fieldErrors } from '@/lib/api';

/** Small form-state helper: client-side validation with the shared Zod schema + server error mapping. */
export function useForm<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return {
    values,
    errors,
    error,
    busy,
    bind: (k: keyof T) => ({
      value: values[k],
      onChange: (e: { target: { value: string } }) =>
        setValues((v) => ({ ...v, [k]: e.target.value })),
      error: errors[k as string],
    }),
    set: (k: keyof T, v: string) => setValues((s) => ({ ...s, [k]: v })),
    reset: () => {
      setValues(initial);
      setErrors({});
      setError(null);
    },
    async submit<S>(schema: z.ZodType<S>, payload: unknown, action: (data: S) => Promise<void>) {
      setError(null);
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        setErrors(
          Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])),
        );
        return;
      }
      setErrors({});
      setBusy(true);
      try {
        await action(parsed.data);
      } catch (err) {
        setErrors(fieldErrors(err));
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
  };
}

export const blank = (v: string) => (v.trim() === '' ? undefined : v);
