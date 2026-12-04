'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { CLASS_MODES } from '@cip/shared-types';
import { createClassSessionSchema, createRecurringScheduleSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  FilterSelect,
  Input,
  Loading,
  PageHeader,
  RangeNav,
  Select,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { ClassList, type SessionRow } from '@/components/sessions-list';
import {
  ApiError,
  api,
  dayRange,
  errorMessage,
  formatDateTime,
  instituteDate,
  instituteDayOf,
} from '@/lib/api';
import { fullName } from '@/lib/hooks';

function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - (dow - 1));
  return d.toISOString().slice(0, 10);
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function ConflictList({ error }: { error: unknown }) {
  const conflicts =
    error instanceof ApiError
      ? ((
          error.body.details as
            { conflicts?: { kind: string; startsAt: string; endsAt: string }[] } | undefined
        )?.conflicts ?? [])
      : [];
  if (!conflicts.length) return null;
  return (
    <ul className="mt-2 list-disc pl-5 text-xs text-red-700 dark:text-red-300">
      {conflicts.slice(0, 8).map((c, i) => (
        <li key={i}>
          {c.kind} busy {formatDateTime(c.startsAt)} –{' '}
          {formatDateTime(c.endsAt, { hour: 'numeric', minute: '2-digit' })}
        </li>
      ))}
    </ul>
  );
}

function ScheduleForm({ onDone }: { onDone: () => void }) {
  const [recurring, setRecurring] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  const f = useForm({
    batchId: '',
    teacherId: '',
    subjectId: '',
    classroomId: '',
    mode: 'OFFLINE',
    date: instituteDate(1),
    startTime: '09:00',
    endTime: '10:00',
    fromDate: instituteDate(1),
    toDate: instituteDate(30),
    title: '',
  });
  const batches = useOptions('/batches');
  const batch = batches.data?.find((b) => b.value === f.values.batchId)?.raw as
    | {
        teachers?: {
          teacher: { id: string; user: { profile: { firstName: string; lastName: string } } };
          subject: { id: string; name: string } | null;
        }[];
      }
    | undefined;
  const subjects = useOptions('/subjects');
  const rooms = useOptions('/classrooms');
  const [lastError, setLastError] = useState<unknown>(null);
  const teacherOptions = useMemo(() => {
    const seen = new Map<string, string>();
    batch?.teachers?.forEach((t) => seen.set(t.teacher.id, fullName(t.teacher.user.profile)));
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [batch]);
  const v = f.values;

  const submit = () => {
    const common = {
      batchId: v.batchId,
      teacherId: v.teacherId,
      subjectId: blank(v.subjectId),
      classroomId: v.mode === 'ONLINE' ? undefined : blank(v.classroomId),
      mode: v.mode,
      title: blank(v.title),
    };
    const run = async (path: string, data: unknown) => {
      try {
        setLastError(null);
        await api.post(path, data);
        onDone();
      } catch (err) {
        setLastError(err);
        throw err;
      }
    };
    if (recurring) {
      return f.submit(
        createRecurringScheduleSchema,
        {
          ...common,
          weekdays,
          startTime: v.startTime,
          endTime: v.endTime,
          fromDate: v.fromDate,
          toDate: v.toDate,
          timezone: 'Asia/Kolkata',
        },
        (d) => run('/timetable/recurring', d),
      );
    }
    return f.submit(
      createClassSessionSchema,
      {
        ...common,
        startsAt: `${v.date}T${v.startTime}:00+05:30`,
        endsAt: `${v.date}T${v.endTime}:00+05:30`,
      },
      (d) => run('/timetable/sessions', d),
    );
  };

  return (
    <Card
      title="Schedule a class"
      description="Clashes with the teacher, batch or room are checked before saving."
      icon="calendar"
      className="mb-6"
    >
      <form
        className="grid gap-4 sm:grid-cols-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="sm:col-span-3">
          <div
            role="radiogroup"
            aria-label="Schedule type"
            className="surface-2 border-theme inline-flex rounded-lg border p-1 text-sm"
          >
            {[
              { v: false, label: 'One class' },
              { v: true, label: 'Weekly recurring' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={recurring === o.v}
                onClick={() => setRecurring(o.v)}
                className={`rounded-md px-3 py-1.5 font-medium transition ${recurring === o.v ? 'surface shadow-card text-brand-700 dark:text-brand-200' : 'muted hover:text-[var(--text)]'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <Select
          label="Batch"
          placeholder="Select batch"
          options={batches.data ?? []}
          {...f.bind('batchId')}
        />
        <Select
          label="Teacher"
          placeholder={
            f.values.batchId
              ? teacherOptions.length
                ? 'Select teacher'
                : 'Assign a teacher to the batch first'
              : 'Select a batch first'
          }
          options={teacherOptions}
          {...f.bind('teacherId')}
        />
        <Select
          label="Subject"
          placeholder="Not specified"
          options={subjects.data ?? []}
          {...f.bind('subjectId')}
        />
        <Select
          label="Mode"
          options={CLASS_MODES.map((m) => ({ value: m, label: m.toLowerCase() }))}
          {...f.bind('mode')}
        />
        {v.mode !== 'ONLINE' && (
          <Select
            label="Classroom"
            placeholder="Select classroom"
            options={rooms.data ?? []}
            {...f.bind('classroomId')}
          />
        )}
        <Input label="Title (optional)" {...f.bind('title')} />
        {recurring ? (
          <>
            <Input label="From" type="date" {...f.bind('fromDate')} />
            <Input label="To" type="date" {...f.bind('toDate')} />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Days</legend>
              <div className="flex flex-wrap gap-1.5 text-sm">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => {
                  const on = weekdays.includes(i + 1);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setWeekdays(on ? weekdays.filter((x) => x !== i + 1) : [...weekdays, i + 1])
                      }
                      className={`h-9 w-11 rounded-lg border text-xs font-semibold transition ${on ? 'border-brand-600 bg-brand-600 text-white' : 'surface border-theme muted hover:text-[var(--text)]'}`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </>
        ) : (
          <Input label="Date" type="date" {...f.bind('date')} />
        )}
        <Input label="Starts (IST)" type="time" {...f.bind('startTime')} />
        <Input
          label="Ends (IST)"
          type="time"
          {...f.bind('endTime')}
          error={f.errors.endsAt ?? f.errors.endTime}
        />
        {f.error && (
          <div className="sm:col-span-3">
            <ErrorState message={f.error} />
            <ConflictList error={lastError} />
          </div>
        )}
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" loading={f.busy}>
            {recurring ? 'Create schedule' : 'Schedule class'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function TimetablePage() {
  const qc = useQueryClient();
  const [week, setWeek] = useState(() => mondayOf(instituteDate()));
  const [open, setOpen] = useState(false);
  const [batchId, setBatchId] = useState('');
  const batches = useOptions('/batches');
  const range = dayRange(week, addDays(week, 6));
  const q = useQuery({
    queryKey: ['/timetable', range, batchId],
    queryFn: () => api.get<SessionRow[]>('/timetable', { ...range, batchId: batchId || undefined }),
  });
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/timetable/sessions/${id}/cancel`, { reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/timetable'] }),
  });

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const sessions = q.data ?? [];
  const countOn = (d: string) =>
    sessions.filter((s) => instituteDayOf(s.startsAt) === d && s.status !== 'CANCELLED').length;
  const today = instituteDate();
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    formatDateTime(`${d}T12:00:00+05:30`, o);
  const weekLabel = `${fmt(week, { day: 'numeric', month: 'short' })} – ${fmt(addDays(week, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const online = sessions.filter((s) => s.mode !== 'OFFLINE' && s.status !== 'CANCELLED').length;
  const cancelled = sessions.filter((s) => s.status === 'CANCELLED').length;

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="Every class across batches. All times are in IST."
        actions={
          <Button onClick={() => setOpen(!open)}>
            <Icon name={open ? 'close' : 'plus'} size={16} />
            {open ? 'Close' : 'Schedule class'}
          </Button>
        }
      />
      {open && (
        <ScheduleForm
          onDone={() => {
            setOpen(false);
            qc.invalidateQueries({ queryKey: ['/timetable'] });
          }}
        />
      )}
      <Toolbar
        end={
          <FilterSelect
            label="Batch"
            className="min-w-[220px]"
            placeholder="All batches"
            options={batches.data ?? []}
            value={batchId}
            onChange={(e) => setBatchId(e.target.value)}
          />
        }
      >
        <RangeNav
          label={weekLabel}
          onPrev={() => setWeek(addDays(week, -7))}
          onNext={() => setWeek(addDays(week, 7))}
          onToday={() => setWeek(mondayOf(instituteDate()))}
          todayLabel="This week"
        />
      </Toolbar>
      <div className="mb-5 grid grid-cols-7 gap-1.5 sm:gap-2">
        {days.map((d) => {
          const n = countOn(d);
          const isToday = d === today;
          return (
            <a
              key={d}
              href={n ? `#day-${d}` : undefined}
              className={`flex flex-col items-center rounded-xl border px-1 py-2.5 text-center transition ${
                isToday
                  ? 'border-brand-600 bg-brand-600 text-white shadow-sm shadow-brand-600/30'
                  : 'surface border-theme shadow-card hover:border-brand-300 dark:hover:border-brand-700'
              } ${n ? '' : 'pointer-events-none'}`}
            >
              <span
                className={`text-[11px] font-semibold uppercase tracking-wide ${isToday ? 'text-white/80' : 'muted'}`}
              >
                {fmt(d, { weekday: 'short' })}
              </span>
              <span className="text-lg font-semibold tabular-nums">
                {fmt(d, { day: 'numeric' })}
              </span>
              <span
                className={`text-[11px] ${isToday ? 'text-white/85' : n ? 'text-brand-600 dark:text-brand-400' : 'muted'}`}
              >
                {n ? `${n} ${n === 1 ? 'class' : 'classes'}` : '—'}
              </span>
            </a>
          );
        })}
      </div>
      {cancel.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(cancel.error)} />
        </div>
      )}
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !sessions.length ? (
        <EmptyState
          icon="calendar"
          title="No classes this week"
          description="Schedule a single class or a weekly series for a batch."
          action={<Button onClick={() => setOpen(true)}>Schedule class</Button>}
        />
      ) : (
        <Card
          title={`${sessions.length - cancelled} classes this week`}
          description={`${online} online${cancelled ? ` · ${cancelled} cancelled` : ''}`}
          icon="calendar"
        >
          <ClassList
            sessions={sessions}
            action={(s) =>
              s.status === 'SCHEDULED' && new Date(s.endsAt).getTime() > Date.now() ? (
                <Button
                  variant="ghost"
                  className="!px-2 !py-1 text-xs text-red-600 dark:text-red-400"
                  onClick={() => {
                    const reason = prompt('Reason for cancelling this class?');
                    if (reason && reason.trim().length >= 3) cancel.mutate({ id: s.id, reason });
                  }}
                >
                  Cancel
                </Button>
              ) : null
            }
          />
        </Card>
      )}
    </>
  );
}
