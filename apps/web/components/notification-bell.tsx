'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, formatDateTime } from '@/lib/api';
import { Icon } from './icons';

interface Notification {
  id: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Inbox + live updates over the notifications WebSocket (reconnects with a fresh token). */
export function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<{ title: string; body: string } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications'),
    refetchInterval: 120_000,
  });

  useEffect(() => {
    const socket = io(apiBase, {
      path: '/ws',
      transports: ['websocket'],
      auth: (cb) => void api.freshAccessToken().then((token) => cb({ token })),
      reconnectionDelayMax: 30_000,
    });
    socket.on('notification', (n: { title: string; body: string }) => {
      setToast(n);
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    });
    // The server closes the socket when the access token expires: reconnect with a fresh one.
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 1000);
    });
    return () => {
      socket.close();
    };
  }, [qc]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const unread = q.data?.unread ?? 0;
  const markAll = async () => {
    await api.post('/notifications/read', {});
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        className="muted relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-black/5 hover:text-[var(--text)] dark:hover:bg-white/5"
        aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="bell" size={18} />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white ring-2 ring-[var(--surface)]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="surface shadow-pop absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border">
          <div className="border-theme flex items-center justify-between border-b px-4 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button className="text-xs text-brand-600 hover:underline" onClick={markAll}>
                Mark all read
              </button>
            )}
          </div>
          <ul className="divide-theme max-h-96 divide-y overflow-y-auto">
            {q.data?.items.map((n) => {
              const body = (
                <>
                  <p className={`text-sm ${n.readAt ? '' : 'font-semibold'}`}>{n.title}</p>
                  <p className="muted text-xs">{n.body}</p>
                  <p className="muted mt-0.5 text-[11px]">{formatDateTime(n.createdAt)}</p>
                </>
              );
              return (
                <li key={n.id} className={n.readAt ? '' : 'bg-brand-50/60 dark:bg-brand-700/10'}>
                  {n.link ? (
                    <Link
                      href={n.link}
                      className="block px-4 py-2.5 hover:bg-[var(--surface-2)]"
                      onClick={() => {
                        setOpen(false);
                        if (!n.readAt)
                          void api
                            .post('/notifications/read', { ids: [n.id] })
                            .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }));
                      }}
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="px-4 py-2.5">{body}</div>
                  )}
                </li>
              );
            })}
            {q.data && !q.data.items.length && (
              <li className="muted px-4 py-6 text-center text-sm">You&apos;re all caught up.</li>
            )}
          </ul>
        </div>
      )}
      {toast && (
        <div
          role="status"
          className="surface shadow-pop fixed bottom-4 right-4 z-50 w-80 rounded-xl border p-4"
        >
          <p className="text-sm font-semibold">{toast.title}</p>
          <p className="muted text-sm">{toast.body}</p>
        </div>
      )}
    </div>
  );
}
