'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABELS, type SystemRole } from '@cip/shared-types';
import { useAuth } from '@/lib/auth';
import { navFor, type NavItem } from '@/lib/nav';
import { Icon } from './icons';
import { Loading } from './ui';
import { InstituteName } from './institute-name';
import { NotificationBell } from './notification-bell';

const iconBtn =
  'relative inline-flex h-9 w-9 items-center justify-center rounded-lg muted transition hover:bg-black/5 hover:text-[var(--text)] dark:hover:bg-white/5';

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  return (
    <button
      type="button"
      className={iconBtn}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem('theme', next ? 'dark' : 'light');
        setDark(next);
      }}
    >
      <Icon name={dark ? 'sun' : 'moon'} size={18} />
    </button>
  );
}

export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <span
      className={`brand-gradient flex shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${className}`}
      aria-hidden
    >
      <Icon name="graduation" size={20} />
    </span>
  );
}

function initials(first?: string, last?: string) {
  return `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || '?';
}

const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** Groups items by section, keeping the first-seen order of sections and items. */
function grouped(items: NavItem[]) {
  const out = new Map<string, NavItem[]>();
  for (const item of items) out.set(item.group, [...(out.get(item.group) ?? []), item]);
  return [...out.entries()];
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
  // The most specific match wins, so /my/courses doesn't also light up a parent entry.
  const current =
    items
      .filter((i) => isActive(pathname, i.href))
      .sort((a, b) => b.href.length - a.href.length)[0] ??
    // Course content lives under /learn; light up the courses entry for it.
    (pathname.startsWith('/learn')
      ? (items.find((i) => i.href === '/my/courses') ?? items.find((i) => i.href === '/courses'))
      : undefined);
  // Pages outside the nav (course content, live rooms) borrow a sensible heading.
  const fallback = pathname.startsWith('/learn')
    ? { group: 'My space', label: user.type === 'STAFF' ? 'Course content' : 'My courses' }
    : pathname.startsWith('/live')
      ? { group: 'Teaching', label: 'Live class' }
      : pathname.startsWith('/account')
        ? { group: 'Account', label: 'My account' }
        : { group: 'Portal', label: 'Portal' };
  const heading = current ?? fallback;
  const roleLabel = user.roles.map((r) => ROLE_LABELS[r as SystemRole] ?? r).join(', ');
  const signOut = async () => {
    await logout();
    router.replace('/login');
  };

  return (
    <div className="flex min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:bg-white focus:p-2"
      >
        Skip to content
      </a>
      <aside
        className={`surface border-theme fixed inset-y-0 left-0 z-40 flex w-68 flex-col border-r transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0 shadow-pop' : '-translate-x-full'}`}
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center gap-3 px-5">
          <BrandMark />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">
              <InstituteName />
            </p>
            <p className="muted text-xs">Learning portal</p>
          </div>
          <button
            type="button"
            className={`${iconBtn} ml-auto lg:hidden`}
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-1">
          {grouped(items).map(([group, groupItems]) => (
            <div key={group}>
              {group !== 'Overview' && (
                <p className="muted mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider">
                  {group}
                </p>
              )}
              <ul className="space-y-0.5">
                {groupItems.map((item) => {
                  const active = current?.href === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`group flex items-center gap-3 rounded-lg px-3 py-[7px] text-sm transition-colors ${
                          active
                            ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                            : 'hover:bg-black/[0.04] dark:hover:bg-white/5'
                        }`}
                      >
                        <Icon
                          name={item.icon}
                          size={18}
                          className={
                            active
                              ? 'text-brand-600 dark:text-brand-300'
                              : 'muted group-hover:text-[var(--text)]'
                          }
                        />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-theme border-t p-3">
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">
              {initials(user.firstName, user.lastName)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium">
                {user.firstName} {user.lastName}
              </p>
              <p className="muted truncate text-xs">{roleLabel}</p>
            </div>
            <button type="button" className={iconBtn} aria-label="Sign out" onClick={signOut}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-theme sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-[var(--surface)]/80 px-4 backdrop-blur-md lg:px-8">
          <button
            type="button"
            className={`${iconBtn} lg:hidden`}
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Icon name="menu" size={20} />
          </button>
          <div className="min-w-0">
            <p className="muted hidden text-xs sm:block">{heading.group}</p>
            <p className="truncate text-sm font-semibold">{heading.label}</p>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
            <ThemeToggle />
            <Link
              href="/account"
              className="ml-2 hidden items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition hover:bg-black/5 sm:flex dark:hover:bg-white/5"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
                {initials(user.firstName, user.lastName)}
              </span>
              <span className="text-sm font-medium">{user.firstName}</span>
            </Link>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8 lg:px-8">
          {user.mfaRequired && !user.mfaEnabled && pathname !== '/account' && (
            <div
              role="status"
              className="mb-6 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <Icon name="alert" size={18} />
              <span>
                Your role requires two-factor authentication.{' '}
                <Link href="/account#mfa" className="font-medium underline">
                  Set it up now
                </Link>
              </span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
