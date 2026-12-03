'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABELS, type SystemRole } from '@cip/shared-types';
import { useAuth } from '@/lib/auth';
import { navFor } from '@/lib/nav';
import { Button, Loading } from './ui';
import { InstituteName } from './institute-name';
import { NotificationBell } from './notification-bell';

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  return (
    <Button
      variant="ghost"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem('theme', next ? 'dark' : 'light');
        setDark(next);
      }}
    >
      {dark ? '☀︎' : '☾'}
    </Button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, router, pathname]);
  useEffect(() => setOpen(false), [pathname]);

  if (loading || !user)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loading />
      </div>
    );

  const items = navFor(user);
  const roleLabel = user.roles.map((r) => ROLE_LABELS[r as SystemRole] ?? r).join(', ');

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-2">
        Skip to content
      </a>
      <aside
        className={`surface border-theme fixed inset-y-0 left-0 z-30 w-64 border-r p-4 transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Main navigation"
      >
        <p className="mb-6 px-2 text-base font-semibold">
          <InstituteName />
        </p>
        <nav className="space-y-1">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`block rounded-lg px-3 py-2 text-sm ${active ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-700/20 dark:text-brand-100' : 'hover:bg-black/5 dark:hover:bg-white/5'}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      {open && (
        <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="surface border-theme flex items-center justify-between gap-3 border-b px-4 py-3">
          <Button
            variant="ghost"
            className="lg:hidden"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            ☰
          </Button>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right text-sm leading-tight">
              <p className="font-medium">
                {user.firstName} {user.lastName}
              </p>
              <p className="muted text-xs">{roleLabel}</p>
            </div>
            <NotificationBell />
            <ThemeToggle />
            <Button
              variant="secondary"
              onClick={async () => {
                await logout();
                router.replace('/login');
              }}
            >
              Sign out
            </Button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          {user.mfaRequired && !user.mfaEnabled && pathname !== '/account' && (
            <div
              role="status"
              className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              Your role requires two-factor authentication.{' '}
              <Link href="/account#mfa" className="font-medium underline">
                Set it up now
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
