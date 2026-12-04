'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { BarChart } from '@/components/bar-chart';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Select,
  Stat,
  Table,
} from '@/components/ui';
import { api, errorMessage, formatDate, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface BatchStats {
  id: string;
  code: string;
  name: string;
  course: string;
  students: number;
  attendanceRate: number | null;
  attendanceMarked: number;
  examAveragePct: number | null;
  submissionRate: number | null;
  ungradedSubmissions: number;
}
interface Daily {
  day: string;
  present: number;
  marked: number;
  rate: number | null;
}
interface InstituteStats {
  counts: {
    activeStudents: number;
    activeTeachers: number;
    activeBatches: number;
    publishedCourses: number;
  };
  attendance: { rate: number | null; marked: number; daily: Daily[] };
  fees: {
    monthly: { month: string; collectedPaise: number; payments: number }[];
    outstandingPaise: number;
    overduePaise: number;
    overdueInvoices: number;
  };
  batches: BatchStats[];
}
interface TeacherStats {
  upcomingClasses7d: number;
  ungradedSubmissions: number;
  attendance: { daily: Daily[] };
  batches: BatchStats[];
}
interface StudentStats {
  attendance: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    rate: number | null;
  };
  exams: {
    id: string;
    title: string;
    batch: string;
    date: string;
    score: number;
    maxMarks: number;
    pct: number | null;
    passed: boolean | null;
  }[];
  assignments: {
    due: number;
    submitted: number;
    late: number;
    submissionRate: number | null;
    averageGradePct: number | null;
  };
  courses: {
    id: string;
    title: string;
    lessons: number;
    completed: number;
    progressPct: number | null;
  }[];
}
interface AiUsage {
  enabled: boolean;
  model: string;
  budgetUsd: number;
  requests: number;
  estimatedCostUsd: number;
}

/** ₹ in Indian short units for chart axes (input in paise). */
const compactInr = (paise: number) => {
  const r = paise / 100;
  if (r >= 1e7) return `₹${+(r / 1e7).toFixed(1)}Cr`;
  if (r >= 1e5) return `₹${+(r / 1e5).toFixed(1)}L`;
  if (r >= 1e3) return `₹${+(r / 1e3).toFixed(1)}k`;
  return `₹${Math.round(r)}`;
};
const pctText = (v: number | null) => (v === null ? '—' : `${v}%`);
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const shortMonth = (ym: string) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

/** Every day in the range, so days without classes show as gaps rather than disappearing. */
function fillDays(daily: Daily[], days: number) {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400_000).toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const d = byDay.get(key);
    out.push({
      key,
      label: shortDay(key),
      value: d?.rate ?? null,
      detail: d ? `${d.present} of ${d.marked} present` : 'No classes marked',
    });
  }
  return out;
}

const batchColumns = [
  {
    header: 'Batch',
    cell: (b: BatchStats) => (
      <div>
        <div className="font-medium">{b.name}</div>
        <div className="muted text-xs">
          {b.code} · {b.course}
        </div>
      </div>
    ),
  },
  { header: 'Students', cell: (b: BatchStats) => b.students, className: 'tabular-nums' },
  {
    header: 'Attendance',
    cell: (b: BatchStats) => pctText(b.attendanceRate),
    className: 'tabular-nums',
  },
  {
    header: 'Exam average',
    cell: (b: BatchStats) => pctText(b.examAveragePct),
    className: 'tabular-nums',
  },
  {
    header: 'Submissions',
    cell: (b: BatchStats) => pctText(b.submissionRate),
    className: 'tabular-nums',
  },
  { header: 'To grade', cell: (b: BatchStats) => b.ungradedSubmissions, className: 'tabular-nums' },
];

async function downloadCsv(path: string, days: number, name: string) {
  const blob = await api.download(path, { days });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function InstituteView({ days }: { days: number }) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['analytics', 'institute', days],
    queryFn: () => api.get<InstituteStats>('/analytics/institute', { days }),
  });
  const ai = useQuery({
    queryKey: ['ai-usage'],
    queryFn: () => api.get<AiUsage>('/ai/usage'),
  });
  const [busy, setBusy] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data!;
  const canFees = user?.permissions.includes(PERMISSIONS.FEES_READ);
  const dl = (path: string, name: string) => {
    setBusy(name);
    downloadCsv(path, days, name)
      .catch((e) => alert(errorMessage(e)))
      .finally(() => setBusy(null));
  };
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active students" value={s.counts.activeStudents} icon="graduation" />
        <Stat
          label="Active teachers"
          value={s.counts.activeTeachers}
          icon="presentation"
          tone="violet"
        />
        <Stat label="Active batches" value={s.counts.activeBatches} icon="layers" tone="green" />
        <Stat
          label={`Attendance (${days} days)`}
          value={pctText(s.attendance.rate)}
          icon="checkCircle"
          tone="amber"
        />
      </div>
      <Card title="Daily attendance rate" icon="checkCircle">
        {s.attendance.marked === 0 ? (
          <EmptyState title="No attendance marked in this period" />
        ) : (
          <BarChart
            label="Daily attendance rate"
            data={fillDays(s.attendance.daily, days)}
            format={(v) => `${v}%`}
            max={100}
          />
        )}
      </Card>
      {canFees && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card title="Fees collected per month" icon="wallet" className="lg:col-span-2">
            {!s.fees.monthly.length ? (
              <EmptyState title="No payments in the last six months" />
            ) : (
              <BarChart
                label="Fees collected per month, net of refunds"
                data={s.fees.monthly.map((m) => ({
                  key: m.month,
                  label: shortMonth(m.month),
                  value: m.collectedPaise,
                  detail: `${m.payments} payment${m.payments === 1 ? '' : 's'}`,
                }))}
                format={(v) => formatInr(v)}
                axisFormat={compactInr}
              />
            )}
          </Card>
          <div className="grid gap-3">
            <Stat label="Outstanding dues" value={formatInr(s.fees.outstandingPaise)} />
            <Stat
              label={`Overdue (${s.fees.overdueInvoices} invoice${s.fees.overdueInvoices === 1 ? '' : 's'})`}
              value={formatInr(s.fees.overduePaise)}
            />
          </div>
        </div>
      )}
      <Card
        title="Batches"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={busy === 'batch-performance.csv'}
              onClick={() => dl('/analytics/reports/batches.csv', 'batch-performance.csv')}
            >
              Batches CSV
            </Button>
            <Button
              variant="secondary"
              loading={busy === 'exam-results.csv'}
              onClick={() => dl('/analytics/reports/exam-results.csv', 'exam-results.csv')}
            >
              Exam results CSV
            </Button>
            {canFees && (
              <Button
                variant="secondary"
                loading={busy === 'payments.csv'}
                onClick={() => dl('/analytics/reports/payments.csv', 'payments.csv')}
              >
                Payments CSV
              </Button>
            )}
          </div>
        }
      >
        {!s.batches.length ? (
          <EmptyState title="No active batches" />
        ) : (
          <Table
            rows={s.batches}
            columns={batchColumns}
            rowKey={(b) => b.id}
            rowHref={(b) => `/batches/${b.id}`}
          />
        )}
      </Card>
      {ai.data && (
        <Card title="AI assistant this month">
          {!ai.data.enabled ? (
            <p className="muted text-sm">
              The AI assistant is not configured (no Anthropic API key on the server).
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Stat label="Requests" value={ai.data.requests} />
              <Stat
                label="Estimated cost"
                value={`$${ai.data.estimatedCostUsd.toFixed(2)} of $${ai.data.budgetUsd}`}
              />
              <Stat label="Model" value={<span className="text-base">{ai.data.model}</span>} />
            </div>
          )}
          <p className="muted mt-3 text-xs">
            Costs are estimated from token counts at list prices; your Anthropic invoice is
            authoritative.
          </p>
        </Card>
      )}
    </div>
  );
}

function TeacherView({ days }: { days: number }) {
  const q = useQuery({
    queryKey: ['analytics', 'teacher', days],
    queryFn: () => api.get<TeacherStats>('/analytics/teacher', { days }),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data!;
  const marked = s.attendance.daily.reduce((n, d) => n + d.marked, 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Your batches" value={s.batches.length} icon="layers" />
        <Stat
          label="Classes in the next 7 days"
          value={s.upcomingClasses7d}
          icon="calendar"
          tone="green"
        />
        <Stat
          label="Submissions to grade"
          value={s.ungradedSubmissions}
          href="/assignments"
          icon="pencil"
          tone="amber"
        />
      </div>
      <Card title="Daily attendance rate in your batches" icon="checkCircle">
        {marked === 0 ? (
          <EmptyState title="No attendance marked in this period" />
        ) : (
          <BarChart
            label="Daily attendance rate in your batches"
            data={fillDays(s.attendance.daily, days)}
            format={(v) => `${v}%`}
            max={100}
          />
        )}
      </Card>
      <Card title="Batches">
        {!s.batches.length ? (
          <EmptyState title="You are not assigned to any active batch" />
        ) : (
          <Table rows={s.batches} columns={batchColumns} rowKey={(b) => b.id} />
        )}
      </Card>
    </div>
  );
}

function StudentProgress({ path, days }: { path: string; days: number }) {
  const q = useQuery({
    queryKey: ['analytics', path, days],
    queryFn: () => api.get<StudentStats>(path, { days }),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data!;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Attendance" value={pctText(s.attendance.rate)} />
        <Stat
          label="Assignments submitted"
          value={s.assignments.due ? `${s.assignments.submitted} / ${s.assignments.due}` : '—'}
        />
        <Stat label="Average assignment grade" value={pctText(s.assignments.averageGradePct)} />
        <Stat label="Exams with results" value={s.exams.length} />
      </div>
      <p className="muted text-xs">
        Attendance: {s.attendance.present} present, {s.attendance.late} late, {s.attendance.absent}{' '}
        absent, {s.attendance.excused} excused.
      </p>
      <Card title="Exam results">
        {!s.exams.length ? (
          <EmptyState title="No published results in this period" />
        ) : (
          <BarChart
            label="Exam scores as a percentage"
            data={s.exams.map((e) => ({
              key: e.id,
              label: e.title.length > 14 ? `${e.title.slice(0, 13)}…` : e.title,
              value: e.pct,
              detail: `${e.score} / ${e.maxMarks} · ${formatDate(e.date)}${e.passed === null ? '' : e.passed ? ' · passed' : ' · below pass mark'}`,
            }))}
            format={(v) => `${v}%`}
            max={100}
          />
        )}
      </Card>
      <Card title="Course progress">
        {!s.courses.length ? (
          <EmptyState title="No courses" />
        ) : (
          <ul className="space-y-3">
            {s.courses.map((c) => (
              <li key={c.id}>
                <div className="flex justify-between text-sm">
                  <Link href={`/learn/${c.id}`} className="font-medium hover:underline">
                    {c.title}
                  </Link>
                  <span className="muted tabular-nums">
                    {c.completed} / {c.lessons} lessons
                  </span>
                </div>
                <div
                  className="mt-1 h-2 overflow-hidden rounded-full"
                  style={{ background: 'var(--chart-grid)' }}
                  role="progressbar"
                  aria-valuenow={c.progressPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${c.progressPct ?? 0}%`, background: 'var(--chart-bar)' }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  if (!user) return <Loading />;
  const institute = user.permissions.includes(PERMISSIONS.REPORTS_READ);
  const view = institute ? 'institute' : user.type === 'TEACHER' ? 'teacher' : 'student';
  return (
    <>
      <PageHeader
        title={view === 'student' ? 'My progress' : 'Analytics'}
        description="Figures are computed from recorded attendance, assignments, exams and payments. A dash means there is no data yet."
        actions={
          <Select
            label="Period"
            value={String(days)}
            onChange={(e) => setDays(Number(e.target.value))}
            options={[
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
              { value: '365', label: 'Last 12 months' },
            ]}
          />
        }
      />
      {view === 'institute' ? (
        <InstituteView days={days} />
      ) : view === 'teacher' ? (
        <TeacherView days={days} />
      ) : (
        <StudentProgress path="/analytics/me" days={days} />
      )}
    </>
  );
}
