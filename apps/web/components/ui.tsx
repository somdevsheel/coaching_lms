'use client';

import Link from 'next/link';
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { useId } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, type IconName } from './icons';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  loading,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  loading?: boolean;
}) {
  const styles = {
    primary:
      'bg-brand-600 text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700 active:bg-brand-800',
    secondary: 'surface border shadow-card hover:bg-[var(--surface-2)]',
    danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700',
    ghost: 'hover:bg-black/5 dark:hover:bg-white/5',
  }[variant];
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
        styles,
        className,
      )}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint && !error && <p className="muted text-xs">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

const inputCls =
  'surface w-full rounded-lg border px-3 py-2 text-sm shadow-xs transition placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 aria-[invalid=true]:border-red-500 dark:hover:border-slate-600';

export function Input({
  label,
  error,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => (
        <input
          id={id}
          aria-invalid={Boolean(error)}
          {...props}
          className={cx(inputCls, props.className)}
        />
      )}
    </Field>
  );
}

export function Textarea({
  label,
  error,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string }) {
  return (
    <Field label={label} error={error}>
      {(id) => (
        <textarea
          id={id}
          aria-invalid={Boolean(error)}
          {...props}
          className={cx(inputCls, props.className)}
        />
      )}
    </Field>
  );
}

export function Select({
  label,
  error,
  options,
  placeholder,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  error?: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Field label={label} error={error}>
      {(id) => (
        <select
          id={id}
          aria-invalid={Boolean(error)}
          {...props}
          className={cx(inputCls, props.className)}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Card({
  title,
  description,
  icon,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('surface shadow-card rounded-2xl border p-5 sm:p-6', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                <Icon name={icon} size={18} />
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="text-[15px] font-semibold leading-6">{title}</h2>}
              {description && <p className="muted text-sm">{description}</p>}
            </div>
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Small label above the title, e.g. a section name. */
  eyebrow?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-400">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[26px]">{title}</h1>
        {description && <p className="muted mt-1 text-sm">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const badgeColors: Record<string, string> = {
  green:
    'bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  amber:
    'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  red: 'bg-red-50 text-red-700 ring-red-600/15 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/15 dark:bg-brand-500/15 dark:text-brand-200 dark:ring-brand-400/20',
  gray: 'bg-slate-50 text-slate-600 ring-slate-500/15 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-400/20',
};

const STATUS_COLOR: Record<string, keyof typeof badgeColors> = {
  ACTIVE: 'green',
  PUBLISHED: 'green',
  ADMITTED: 'blue',
  SCHEDULED: 'blue',
  COMPLETED: 'gray',
  PLANNED: 'amber',
  DRAFT: 'amber',
  INQUIRY: 'amber',
  APPLICATION_SUBMITTED: 'amber',
  UNDER_REVIEW: 'amber',
  PENDING_VERIFICATION: 'amber',
  SUSPENDED: 'red',
  CANCELLED: 'red',
  WITHDRAWN: 'red',
  DEACTIVATED: 'red',
  ARCHIVED: 'gray',
  INACTIVE: 'gray',
  RESULTS_PUBLISHED: 'blue',
  CLOSED: 'gray',
  ISSUED: 'blue',
  PARTIALLY_PAID: 'amber',
  PAID: 'green',
  OVERDUE: 'red',
  READY: 'green',
  UPLOADED: 'amber',
  PROCESSING: 'amber',
  FAILED: 'red',
  IN_PROGRESS: 'amber',
  SUBMITTED: 'blue',
  GRADED: 'green',
  LATE: 'amber',
  PRESENT: 'green',
  ABSENT: 'red',
  EXCUSED: 'gray',
};

const dotColors: Record<string, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  blue: 'bg-brand-500',
  gray: 'bg-slate-400',
};

export function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLOR[status] ?? 'gray';
  const text = status.replace(/_/g, ' ').toLowerCase();
  return (
    <Badge color={color}>
      <span aria-hidden className={cx('mr-1.5 h-1.5 w-1.5 rounded-full', dotColors[color])} />
      {text}
    </Badge>
  );
}

export function Badge({
  children,
  color = 'gray',
}: {
  children: ReactNode;
  color?: keyof typeof badgeColors;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset',
        badgeColors[color],
      )}
    >
      {children}
    </span>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cx(
        'inline-block animate-spin rounded-full border-2 border-current border-t-transparent',
        small ? 'h-4 w-4' : 'h-6 w-6',
      )}
    />
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="muted flex items-center gap-3 py-10 text-sm">
      <Spinner /> {label}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon = 'inbox',
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="surface-2 border-theme flex flex-col items-center rounded-xl border border-dashed px-6 py-10 text-center">
      <span className="surface shadow-card muted mb-3 flex h-10 w-10 items-center justify-center rounded-full border">
        <Icon name={icon} size={18} />
      </span>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="muted mt-1 max-w-sm text-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
    >
      <div className="flex items-center justify-between gap-4">
        <span>{message}</span>
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

export function Notice({
  children,
  tone = 'success',
}: {
  children: ReactNode;
  tone?: 'success' | 'info';
}) {
  return (
    <div
      role="status"
      className={cx(
        'rounded-lg px-4 py-3 text-sm',
        tone === 'success'
          ? 'bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300'
          : 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100',
      )}
    >
      {children}
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

/** Responsive table: horizontal scroll on narrow screens. */
export function Table<T>({
  rows,
  columns,
  rowKey,
  rowHref,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  rowHref?: (r: T) => string;
}) {
  const router = useRouter();
  return (
    <div className="border-theme surface shadow-card overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="surface-2 border-theme border-b">
          <tr>
            {columns.map((c) => (
              <th
                key={c.header}
                scope="col"
                className={cx(
                  'muted px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={cx(
                'border-theme border-b transition-colors last:border-0 hover:bg-[var(--surface-2)]',
                rowHref && 'cursor-pointer',
              )}
              onClick={
                rowHref
                  ? (e) => {
                      // Let links, buttons and inputs inside the row do their own thing.
                      if ((e.target as HTMLElement).closest('a,button,input,select,textarea,label'))
                        return;
                      router.push(rowHref(r));
                    }
                  : undefined
              }
            >
              {columns.map((c, i) => (
                <td key={c.header} className={cx('px-4 py-3', c.className)}>
                  {i === 0 && rowHref ? (
                    <Link
                      className="font-medium text-[var(--text)] decoration-brand-400 underline-offset-4 hover:text-brand-600 hover:underline dark:hover:text-brand-300"
                      href={rowHref(r)}
                    >
                      {c.cell(r)}
                    </Link>
                  ) : (
                    c.cell(r)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="muted mt-3 flex items-center justify-between text-sm">
      <span>
        {total === 0
          ? 'No results'
          : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

const statTones = {
  blue: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300',
  green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300',
};

export function Stat({
  label,
  value,
  href,
  icon,
  tone = 'blue',
  hint,
}: {
  label: string;
  value: ReactNode;
  href?: string;
  icon?: IconName;
  tone?: keyof typeof statTones;
  /** Small line under the value, e.g. "of 24 enrolled". */
  hint?: ReactNode;
}) {
  const body = (
    <div
      className={cx(
        'surface shadow-card flex h-full items-start justify-between gap-3 rounded-2xl border p-4 sm:p-5',
        href &&
          'transition hover:-translate-y-0.5 hover:border-brand-300 dark:hover:border-brand-700',
      )}
    >
      <div className="min-w-0">
        <p className="muted text-[13px] font-medium">{label}</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
        {hint && <p className="muted mt-1 text-xs">{hint}</p>}
      </div>
      {icon && (
        <span
          className={cx(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
            statTones[tone],
          )}
        >
          <Icon name={icon} size={20} />
        </span>
      )}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}

const avatarTones = [
  'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200',
  'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200',
  'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200',
  'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-200',
];

/** Stable small hash so the same name always gets the same colour. */
export function hashIndex(text: string, mod: number) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h) % mod;
}

/** Initials avatar; colour is derived from the name. */
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const letters =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?';
  return (
    <span
      aria-hidden
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        avatarTones[hashIndex(name, avatarTones.length)],
        size === 'sm' && 'h-7 w-7 text-[11px]',
        size === 'md' && 'h-9 w-9 text-xs',
        size === 'lg' && 'h-14 w-14 text-lg',
      )}
    >
      {letters}
    </span>
  );
}

/** Name with avatar and an optional secondary line, for table cells and lists. */
export function Person({
  name,
  sub,
  size = 'md',
}: {
  name: string;
  sub?: ReactNode;
  size?: 'sm' | 'md';
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={name} size={size} />
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-medium">{name}</span>
        {sub && <span className="muted block truncate text-xs font-normal">{sub}</span>}
      </span>
    </span>
  );
}

/** Search box with a leading icon; `label` is visually hidden. */
export function SearchField({
  label,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={cx('relative block', className)}>
      <span className="sr-only">{label}</span>
      <Icon
        name="search"
        size={16}
        className="muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
      />
      <input type="search" {...props} className={cx(inputCls, 'pl-9')} />
    </label>
  );
}

/** Compact select for toolbars; `label` is visually hidden. */
export function FilterSelect({
  label,
  options,
  placeholder,
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="sr-only">{label}</span>
      <select {...props} className={inputCls}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A row of filters above a list. */
export function Toolbar({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2.5">
      {children}
      {end && <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div>}
    </div>
  );
}

/** Previous / current / next stepper with a label, e.g. for weeks. */
export function RangeNav({
  label,
  onPrev,
  onNext,
  onToday,
  todayLabel = 'Today',
  nextDisabled,
}: {
  label: ReactNode;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
  todayLabel?: string;
  nextDisabled?: boolean;
}) {
  const btn =
    'inline-flex h-9 items-center justify-center px-2.5 transition hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="surface shadow-card border-theme inline-flex overflow-hidden rounded-lg border">
        <button type="button" className={btn} onClick={onPrev} aria-label="Previous">
          <Icon name="chevronLeft" size={16} />
        </button>
        {onToday && (
          <button
            type="button"
            className={cx(btn, 'border-theme border-x px-3 text-sm font-medium')}
            onClick={onToday}
          >
            {todayLabel}
          </button>
        )}
        <button
          type="button"
          className={btn}
          onClick={onNext}
          disabled={nextDisabled}
          aria-label="Next"
        >
          <Icon name="chevronRight" size={16} />
        </button>
      </div>
      <span className="text-sm font-semibold">{label}</span>
    </div>
  );
}

const barTones = {
  blue: 'bg-brand-600',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
};

export function ProgressBar({
  value,
  tone,
  className,
  label,
}: {
  /** 0–100 */
  value: number;
  tone?: keyof typeof barTones;
  className?: string;
  label?: string;
}) {
  const v = Math.max(0, Math.min(100, value));
  const t = tone ?? (v >= 75 ? 'green' : v >= 50 ? 'blue' : v >= 35 ? 'amber' : 'red');
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cx(
        'h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700',
        className,
      )}
    >
      <div
        className={cx('h-full rounded-full transition-all', barTones[t])}
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

/** Label/value pairs, e.g. a profile. */
export function DefinitionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-[var(--border)] text-sm">
      {items.map((it) => (
        <div key={it.label} className="grid grid-cols-3 gap-3 py-2.5 first:pt-0 last:pb-0">
          <dt className="muted">{it.label}</dt>
          <dd className="col-span-2 min-w-0 break-words font-medium">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Back link shown above a detail page header. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="muted mb-3 inline-flex items-center gap-1 text-sm transition hover:text-[var(--text)]"
    >
      <Icon name="chevronLeft" size={16} />
      {children}
    </Link>
  );
}

/** Circular percentage gauge. */
export function ScoreRing({
  value,
  size = 120,
  label,
  children,
}: {
  /** 0–100 */
  value: number;
  size?: number;
  label: string;
  children?: ReactNode;
}) {
  const v = Math.max(0, Math.min(100, value));
  const r = 42;
  const c = 2 * Math.PI * r;
  const tone =
    v >= 75
      ? 'stroke-emerald-500'
      : v >= 50
        ? 'stroke-brand-500'
        : v >= 35
          ? 'stroke-amber-500'
          : 'stroke-red-500';
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          className="stroke-slate-200 dark:stroke-slate-700"
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          className={cx(tone, 'transition-all duration-700')}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
        {children}
      </div>
    </div>
  );
}
