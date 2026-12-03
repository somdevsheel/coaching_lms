'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { CLASS_MODES } from '@cip/shared-types';
import { createClassSessionSchema, createRecurringScheduleSchema } from '@cip/validation';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Select,
  StatusBadge,
} from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import type { SessionRow } from '@/components/sessions-list';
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
    <Card title="Schedule a class" className="mb-6">
      <form
        className="grid gap-4 sm:grid-cols-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex gap-4 text-sm sm:col-span-3">
          <label className="flex items-center gap-2">
            <input type="radio" checked={!recurring} onChange={() => setRecurring(false)} /> One
            class
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={recurring} onChange={() => setRecurring(true)} /> Weekly
            recurring
          </label>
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
              <div className="flex flex-wrap gap-2 text-sm">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
                  <label key={d} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={weekdays.includes(i + 1)}
                      onChange={(e) =>
                        setWeekdays(
                          e.target.checked
                            ? [...weekdays, i + 1]
                            : weekdays.filter((x) => x !== i + 1),
                        )
                      }
                    />
                    {d}
                  </label>
                ))}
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
  const byDay = (d: string) => (q.data ?? []).filter((s) => instituteDayOf(s.startsAt) === d);

  return (
    <>
      <PageHeader
        title="Timetable"
        description="All times shown in IST."
        actions={
          <Button onClick={() => setOpen(!open)}>{open ? 'Close' : 'Schedule class'}</Button>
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
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Button variant="secondary" onClick={() => setWeek(addDays(week, -7))}>
          ← Previous
        </Button>
        <Button variant="secondary" onClick={() => setWeek(mondayOf(instituteDate()))}>
          This week
        </Button>
        <Button variant="secondary" onClick={() => setWeek(addDays(week, 7))}>
          Next →
        </Button>
        <div className="min-w-[220px]">
          <Select
            label="Batch"
            placeholder="All batches"
            options={batches.data ?? []}
            value={batchId}
            onChange={(e) => setBatchId(e.target.value)}
          />
        </div>
      </div>
      {cancel.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(cancel.error)} />
        </div>
      )}
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} />
      ) : !q.data?.length ? (
        <EmptyState title="No classes this week" />
      ) : (
        <div className="space-y-4">
          {days.map((d) => {
            const items = byDay(d);
            if (!items.length) return null;
            return (
              <Card
                key={d}
                title={formatDateTime(`${d}T12:00:00+05:30`, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              >
                <ul className="divide-y divide-[var(--border)]">
                  {items.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">
                          {formatDateTime(s.startsAt, { hour: 'numeric', minute: '2-digit' })}–
                          {formatDateTime(s.endsAt, { hour: 'numeric', minute: '2-digit' })} ·{' '}
                          {s.subject?.name ?? s.title ?? 'Class'} · {s.batch.name}
                        </p>
                        <p className="muted">
                          {fullName(s.teacher.user.profile)}
                          {s.classroom ? ` · ${s.classroom.name}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge color={s.mode === 'ONLINE' ? 'blue' : 'gray'}>
                          {s.mode.toLowerCase()}
                        </Badge>
                        <StatusBadge status={s.status} />
                        {s.status === 'SCHEDULED' && (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              const reason = prompt('Reason for cancelling this class?');
                              if (reason && reason.trim().length >= 3)
                                cancel.mutate({ id: s.id, reason });
                            }}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
