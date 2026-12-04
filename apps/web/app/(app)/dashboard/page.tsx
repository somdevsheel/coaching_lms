'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PERMISSIONS, type Paginated } from '@cip/shared-types';
import { BarChart } from '@/components/bar-chart';
import { Icon, type IconName } from '@/components/icons';
import { Card, EmptyState, Stat, StatusBadge, Table } from '@/components/ui';
import { SessionsList } from '@/components/sessions-list';
import { useAuth } from '@/lib/auth';
import { api, formatDate, formatInr, INSTITUTE_TZ, instituteDate } from '@/lib/api';
import { can } from '@/lib/nav';
import { fullName } from '@/lib/hooks';

interface Daily {
  day: string;
  present: number;
  marked: number;
  rate: number | null;
}

function useTotal(path: string, query: Record<string, string> = {}, enabled = true) {
  return useQuery({
    queryKey: ['total', path, query],
    queryFn: () =>
      api.get<Paginated<unknown>>(path, { pageSize: 1, ...query }).then((r) => r.total),
    enabled,
  });
}

const show = (q: { data?: number | string | null; isLoading: boolean }) =>
  q.isLoading ? '…' : (q.data ?? '—');
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);

function greeting() {
  const h = Number(
    new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: INSTITUTE_TZ }),
  );
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Gradient welcome banner with today's date and up to three shortcuts. */
function Hero({
  name,
  subtitle,
  links,
}: {
  name: string;
  subtitle: string;
  links: { href: string; label: string; icon: IconName }[];
}) {
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: INSTITUTE_TZ,
  });
  return (
    <section className="brand-gradient relative mb-6 overflow-hidden rounded-2xl p-6 text-white shadow-sm sm:p-8">
      <div className="bg-dots pointer-events-none absolute inset-0 opacity-50" />
      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm text-white/70">{today}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {greeting()}, {name}
          </h1>
          <p className="mt-1.5 text-sm text-white/75">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-3.5 py-2 text-sm font-medium ring-1 ring-white/20 backdrop-blur transition-colors duration-200 hover:bg-white/20"
            >
              <Icon name={l.icon} size={16} />
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
      href={href}
    >
      {children}
      <Icon name="arrowRight" size={14} />
    </Link>
  );
}

const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Last 14 days of attendance, gaps for days with no marked classes. */
function attendanceBars(daily: Daily[], days = 14) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  return Array.from({ length: days }, (_, i) => {
    const key = instituteDate(i - days + 1);
    const d = byDay.get(key);
    return {
      key,
      label: shortDay(key),
      value: d?.rate ?? null,
      detail: d ? `${d.present} of ${d.marked} present` : 'No classes marked',
    };
  });
}

function AttendanceCard({ daily, href }: { daily?: Daily[]; href: string }) {
  return (
    <Card
      title="Attendance, last 14 days"
      description="Share of marked students present each day"
      icon="checkCircle"
      actions={<CardLink href={href}>Details</CardLink>}
    >
      {!daily ? (
        <div className="h-[180px]" />
      ) : !daily.some((d) => d.marked > 0) ? (
        <EmptyState title="No attendance marked yet" icon="checkCircle" />
      ) : (
        <BarChart
          label="Daily attendance rate, last 14 days"
          data={attendanceBars(daily)}
          format={(v) => `${v}%`}
          max={100}
        />
      )}
    </Card>
  );
}

function StaffDashboard() {
  const { user } = useAuth();
  const canStudents = can(user, PERMISSIONS.STUDENTS_READ);
  const canReports = can(user, PERMISSIONS.REPORTS_READ);
  const canFees = can(user, PERMISSIONS.FEES_READ);
  const activeStudents = useTotal('/students', { status: 'ACTIVE' }, canStudents);
  const pending = useTotal('/students', { status: 'APPLICATION_SUBMITTED' }, canStudents);
  const teachers = useTotal('/teachers', {}, can(user, PERMISSIONS.TEACHERS_READ));
  const batches = useTotal('/batches', { status: 'ACTIVE' }, can(user, PERMISSIONS.BATCHES_READ));
  const stats = useQuery({
    queryKey: ['analytics', 'institute', 14],
    queryFn: () =>
      api.get<{
        attendance: { rate: number | null; daily: Daily[] };
        fees: { outstandingPaise: number; overduePaise: number; overdueInvoices: number };
      }>('/analytics/institute', { days: 14 }),
    enabled: canReports,
  });
  const recent = useQuery({
    queryKey: ['recent-admissions'],
    queryFn: () =>
      api.get<
        Paginated<{
          id: string;
          studentCode: string;
          status: string;
          createdAt: string;
          user: { profile: { firstName: string; lastName: string } };
        }>
      >('/students', { pageSize: 5, sortBy: 'createdAt', sortOrder: 'desc' }),
    enabled: canStudents,
  });
  const today = instituteDate();
  const links = [
    canStudents && { href: '/students', label: 'Students', icon: 'graduation' as const },
    can(user, PERMISSIONS.TIMETABLE_MANAGE) && {
      href: '/timetable',
      label: 'Timetable',
      icon: 'calendar' as const,
    },
    canReports && { href: '/analytics', label: 'Analytics', icon: 'chart' as const },
  ].filter(Boolean) as { href: string; label: string; icon: IconName }[];

  return (
    <>
      <Hero
        name={user?.firstName ?? ''}
        subtitle="Here's what's happening at the institute today."
        links={links}
      />
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {canStudents && (
          <Stat
            label="Active students"
            value={show(activeStudents)}
            href="/students?status=ACTIVE"
            icon="graduation"
          />
        )}
        {can(user, PERMISSIONS.TEACHERS_READ) && (
          <Stat
            label="Teachers"
            value={show(teachers)}
            href="/teachers"
            icon="presentation"
            tone="violet"
          />
        )}
        {can(user, PERMISSIONS.BATCHES_READ) && (
          <Stat
            label="Active batches"
            value={show(batches)}
            href="/batches"
            icon="layers"
            tone="green"
          />
        )}
        {canStudents && (
          <Stat
            label="Applications to review"
            value={show(pending)}
            href="/students?status=APPLICATION_SUBMITTED"
            icon="inbox"
            tone="amber"
          />
        )}
      </div>
      {canReports && (
        <div className="mb-6 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <AttendanceCard daily={stats.data?.attendance.daily} href="/analytics" />
          </div>
          <div className="grid content-start gap-4">
            <Stat
              label="Attendance, 14 days"
              value={stats.isLoading ? '…' : pct(stats.data?.attendance.rate)}
              icon="trendingUp"
              tone="green"
            />
            {canFees && (
              <Stat
                label="Outstanding fees"
                value={stats.data ? formatInr(stats.data.fees.outstandingPaise) : '…'}
                href="/fees"
                icon="wallet"
                tone="slate"
              />
            )}
            {canFees && (
              <Stat
                label="Overdue"
                value={stats.data ? formatInr(stats.data.fees.overduePaise) : '…'}
                hint={
                  stats.data
                    ? `${stats.data.fees.overdueInvoices} invoice${stats.data.fees.overdueInvoices === 1 ? '' : 's'} past due`
                    : undefined
                }
                href="/fees"
                icon="alert"
                tone="red"
              />
            )}
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {can(user, PERMISSIONS.TIMETABLE_READ) && (
          <Card
            title="Today's classes"
            icon="calendar"
            actions={<CardLink href="/timetable">Timetable</CardLink>}
          >
            <SessionsList
              fromDate={today}
              toDate={today}
              path="/timetable"
              emptyText="No classes scheduled today."
            />
          </Card>
        )}
        {canStudents && (
          <Card
            title="Recent admissions"
            icon="graduation"
            actions={<CardLink href="/students">All students</CardLink>}
          >
            {recent.data &&
              (recent.data.items.length ? (
                <Table
                  rows={recent.data.items}
                  rowKey={(r) => r.id}
                  rowHref={(r) => `/students/${r.id}`}
                  columns={[
                    { header: 'Student', cell: (r) => fullName(r.user.profile) },
                    { header: 'ID', cell: (r) => r.studentCode },
                    { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
                    { header: 'Created', cell: (r) => formatDate(r.createdAt) },
                  ]}
                />
              ) : (
                <EmptyState title="No students yet" icon="graduation" />
              ))}
          </Card>
        )}
      </div>
    </>
  );
}

function TeacherDashboard() {
  const { user } = useAuth();
  const s = useQuery({
    queryKey: ['analytics', 'teacher', 14],
    queryFn: () =>
      api.get<{
        upcomingClasses7d: number;
        ungradedSubmissions: number;
        attendance: { daily: Daily[] };
        batches: { students: number }[];
      }>('/analytics/teacher', { days: 14 }),
  });
  const students = s.data?.batches.reduce((n, b) => n + b.students, 0);
  return (
    <>
      <Hero
        name={user?.firstName ?? ''}
        subtitle="Your teaching schedule and what needs your attention."
        links={[
          { href: '/attendance', label: 'Take attendance', icon: 'checkCircle' },
          { href: '/assignments', label: 'Grade work', icon: 'pencil' },
          { href: '/ai', label: 'AI assistant', icon: 'sparkles' },
        ]}
      />
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat
          label="Your batches"
          value={show({ ...s, data: s.data?.batches.length })}
          href="/my/batches"
          icon="layers"
        />
        <Stat
          label="Students taught"
          value={show({ ...s, data: students })}
          icon="graduation"
          tone="violet"
        />
        <Stat
          label="Classes in the next 7 days"
          value={show({ ...s, data: s.data?.upcomingClasses7d })}
          href="/my/timetable"
          icon="calendar"
          tone="green"
        />
        <Stat
          label="Submissions to grade"
          value={show({ ...s, data: s.data?.ungradedSubmissions })}
          href="/assignments"
          icon="pencil"
          tone="amber"
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Today" icon="clock">
          <SessionsList
            fromDate={instituteDate()}
            toDate={instituteDate()}
            emptyText="No classes today."
          />
        </Card>
        <AttendanceCard daily={s.data?.attendance.daily} href="/analytics" />
        <Card
          title="Next 7 days"
          icon="calendar"
          className="lg:col-span-2"
          actions={<CardLink href="/my/timetable">Full timetable</CardLink>}
        >
          <SessionsList
            fromDate={instituteDate(1)}
            toDate={instituteDate(7)}
            emptyText="Nothing scheduled this week."
          />
        </Card>
      </div>
    </>
  );
}

function StudentDashboard() {
  const { user } = useAuth();
  const s = useQuery({
    queryKey: ['analytics', 'me'],
    queryFn: () =>
      api.get<{
        attendance: { rate: number | null; present: number; late: number; absent: number };
        assignments: { due: number; submitted: number; averageGradePct: number | null };
        exams: { pct: number | null }[];
        courses: {
          id: string;
          title: string;
          lessons: number;
          completed: number;
          progressPct: number | null;
        }[];
      }>('/analytics/me'),
  });
  const d = s.data;
  const examAvg = d?.exams.filter((e) => e.pct !== null).map((e) => e.pct!) ?? [];
  const avg = examAvg.length
    ? Math.round(examAvg.reduce((a, b) => a + b, 0) / examAvg.length)
    : null;
  return (
    <>
      <Hero
        name={user?.firstName ?? ''}
        subtitle="Your classes, learning and progress at a glance."
        links={[
          { href: '/my/courses', label: 'Continue learning', icon: 'book' },
          { href: '/ai', label: 'Ask the AI tutor', icon: 'sparkles' },
        ]}
      />
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat
          label="Attendance"
          value={s.isLoading ? '…' : pct(d?.attendance.rate)}
          hint={
            d
              ? `${d.attendance.present + d.attendance.late} present · ${d.attendance.absent} absent`
              : undefined
          }
          href="/my/attendance"
          icon="checkCircle"
          tone="green"
        />
        <Stat
          label="Exam average"
          value={s.isLoading ? '…' : pct(avg)}
          hint={
            d ? `${examAvg.length} result${examAvg.length === 1 ? '' : 's'} released` : undefined
          }
          href="/my/exams"
          icon="clipboard"
          tone="violet"
        />
        <Stat
          label="Assignments submitted"
          value={d ? `${d.assignments.submitted}/${d.assignments.due}` : '…'}
          href="/my/assignments"
          icon="pencil"
          tone="amber"
        />
        <Stat
          label="Average grade"
          value={s.isLoading ? '…' : pct(d?.assignments.averageGradePct)}
          icon="trendingUp"
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Today" icon="clock">
          <SessionsList
            fromDate={instituteDate()}
            toDate={instituteDate()}
            emptyText="No classes today."
          />
        </Card>
        <Card
          title="Course progress"
          icon="book"
          actions={<CardLink href="/my/courses">My courses</CardLink>}
        >
          {!d?.courses.length ? (
            <EmptyState title={s.isLoading ? 'Loading…' : 'No courses yet'} icon="book" />
          ) : (
            <ul className="space-y-4">
              {d.courses.map((c) => (
                <li key={c.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium">{c.title}</span>
                    <span className="muted shrink-0 tabular-nums">
                      {c.completed}/{c.lessons} lessons
                    </span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-[var(--chart-grid)]"
                    role="progressbar"
                    aria-label={`${c.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={c.progressPct ?? 0}
                  >
                    <div
                      className="h-full rounded-full bg-brand-600 transition-[width] duration-300"
                      style={{ width: `${c.progressPct ?? 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Next 7 days"
          icon="calendar"
          className="lg:col-span-2"
          actions={<CardLink href="/my/timetable">Full timetable</CardLink>}
        >
          <SessionsList
            fromDate={instituteDate(1)}
            toDate={instituteDate(7)}
            emptyText="Nothing scheduled this week."
          />
        </Card>
      </div>
    </>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.type === 'STAFF') return <StaffDashboard />;
  if (user.type === 'TEACHER') return <TeacherDashboard />;
  return <StudentDashboard />;
}
