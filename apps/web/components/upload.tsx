'use client';

import { useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { SignedUrl } from '@/lib/types';
import { Button } from './ui';

/** File picker + multipart upload with a progress bar. */
export function UploadButton<T>({
  path,
  accept,
  label,
  fields,
  onUploaded,
  variant = 'secondary',
}: {
  path: string;
  accept: string;
  label: string;
  fields?: Record<string, string>;
  onUploaded: (result: T) => void;
  variant?: 'primary' | 'secondary';
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File) {
    setError(null);
    setProgress(0);
    const form = new FormData();
    for (const [k, v] of Object.entries(fields ?? {})) form.append(k, v);
    form.append('file', file);
    try {
      onUploaded(await api.upload<T>(path, form, setProgress));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="space-y-1">
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void send(f);
        }}
      />
      <Button
        type="button"
        variant={variant}
        loading={progress !== null}
        onClick={() => input.current?.click()}
      >
        {progress !== null ? `Uploading ${Math.round(progress * 100)}%` : label}
      </Button>
      {progress !== null && (
        <div className="h-1 w-full overflow-hidden rounded bg-black/10" aria-hidden>
          <div className="h-full bg-brand-600" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Opens a signed link in a new tab. The tab is opened synchronously (inside the click) so pop-up
 * blockers allow it, then pointed at the URL once the API returns it.
 */
export async function openSigned(get: () => Promise<SignedUrl>): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try {
    const { url } = await get();
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else window.location.href = url;
  } catch (err) {
    tab?.close();
    alert(errorMessage(err));
  }
}
