'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  Notice,
  PageHeader,
} from '@/components/ui';
import { api, errorMessage, formatDateTime } from '@/lib/api';

type Status = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
const STATUSES: { value: Status; label: string; short: string }[] = [
  { value: 'PRESENT', label: 'Present', short: 'P' },
  { value: 'ABSENT', label: 'Absent', short: 'A' },
  { value: 'LATE', label: 'Late', short: 'L' },
  { value: 'EXCUSED', label: 'Excused', short: 'E' },
];

interface Sheet {
  session: {
    id: string;
    startsAt: string;
    endsAt: string;
    status: string;
    mode: string;
    batch: { name: string; code: string };
    subject: { name: string } | null;
  };
  canMark: boolean;
  canCorrect: boolean;
  windowOpen: boolean;
  students: {
    studentId: string;
    liveSeconds: number;
    studentCode: string;
    firstName: string;
    lastName: string;
    status: Status | null;
    note: string | null;
    correctedAt: string | null;
  }[];
}

export default function AttendanceSheetPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const qc = useQueryClient();
  const sheet = useQuery({
    queryKey: ['attendance', sessionId],
    queryFn: () => api.get<Sheet>(`/attendance/sessions/${sessionId}`),
  });
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (sheet.data)
      setMarks(
        Object.fromEntries(
          sheet.data.students.filter((s) => s.status).map((s) => [s.studentId, s.status!]),
        ),
      );
  }, [sheet.data]);

  const save = useMutation({
    mutationFn: () =>
      api.put<Sheet>(`/attendance/sessions/${sessionId}`, {
        records: Object.entries(marks).map(([studentId, status]) => ({ studentId, status })),
        correctionReason: correction ? reason : undefined,
      }),
    onSuccess: (data) => {
      qc.setQueryData(['attendance', sessionId], data);
      setSaved(true);
      setReason('');
    },
  });

  if (sheet.isLoading) return <Loading />;
  if (sheet.error) return <ErrorState message={errorMessage(sheet.error)} />;
  const d = sheet.data!;
  const correction = !d.canMark && d.canCorrect;
  const editable = d.canMark || d.canCorrect;
  const counts = STATUSES.map((s) => ({
    ...s,
    n: Object.values(marks).filter((m) => m === s.value).length,
  }));

  return (
    <>
      <PageHeader
        title={`${d.session.subject?.name ?? 'Class'} · ${d.session.batch.name}`}
        description={`${formatDateTime(d.session.startsAt)} – ${formatDateTime(d.session.endsAt, { timeStyle: 'short' })}`}
      />
      {d.session.status === 'CANCELLED' && (
        <div className="mb-4">
          <Notice tone="info">This class was cancelled; attendance is not taken.</Notice>
        </div>
      )}
      {!editable && d.session.status !== 'CANCELLED' && (
        <div className="mb-4">
          <Notice tone="info">
            {d.windowOpen
              ? 'You can view this register but not change it.'
              : 'The attendance window is closed. An academic manager can correct it.'}
          </Notice>
        </div>
      )}
      {saved && (
        <div className="mb-4">
          <Notice>Attendance saved.</Notice>
        </div>
      )}
      {save.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(save.error)} />
        </div>
      )}
      <Card
        title={`${d.students.length} students`}
        actions={
          editable && (
            <Button
              variant="secondary"
              onClick={() =>
                setMarks(Object.fromEntries(d.students.map((s) => [s.studentId, 'PRESENT'])))
              }
            >
              Mark all present
            </Button>
          )
        }
      >
        {d.students.length === 0 ? (
          <EmptyState title="No students were in this batch at the time of the class." />
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {d.students.map((s) => (
              <li
                key={s.studentId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div>
                  <p className="font-medium">
                    {s.firstName} {s.lastName}
                  </p>
                  <p className="muted text-xs">
                    {s.studentCode}
                    {s.correctedAt ? ' · corrected' : ''}
                    {d.session.mode !== 'OFFLINE' &&
                      ` · ${s.liveSeconds ? `${Math.max(1, Math.round(s.liveSeconds / 60))} min in live class` : 'did not join live'}`}
                  </p>
                </div>
                <fieldset className="flex gap-1" disabled={!editable}>
                  <legend className="sr-only">
                    Attendance for {s.firstName} {s.lastName}
                  </legend>
                  {STATUSES.map((st) => {
                    const active = marks[s.studentId] === st.value;
                    return (
                      <label
                        key={st.value}
                        title={st.label}
                        className={`cursor-pointer rounded-md border px-2.5 py-1 text-sm ${
                          active
                            ? st.value === 'ABSENT'
                              ? 'border-red-600 bg-red-600 text-white'
                              : 'border-brand-600 bg-brand-600 text-white'
                            : 'hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <input
                          type="radio"
                          className="sr-only"
                          name={`att-${s.studentId}`}
                          value={st.value}
                          checked={active}
                          onChange={() => setMarks((m) => ({ ...m, [s.studentId]: st.value }))}
                          aria-label={st.label}
                        />
                        {st.short}
                      </label>
                    );
                  })}
                </fieldset>
              </li>
            ))}
          </ul>
        )}
        {editable && d.students.length > 0 && (
          <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
            <div className="flex flex-wrap gap-2 text-sm">
              {counts.map((c) => (
                <Badge key={c.value} color={c.value === 'ABSENT' ? 'red' : 'gray'}>
                  {c.label}: {c.n}
                </Badge>
              ))}
              <Badge color="amber">Unmarked: {d.students.length - Object.keys(marks).length}</Badge>
            </div>
            {correction && (
              <Input
                label="Reason for correction"
                hint="Recorded in the audit log."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
            <Button
              loading={save.isPending}
              disabled={Object.keys(marks).length === 0 || (correction && reason.trim().length < 5)}
              onClick={() => {
                setSaved(false);
                save.mutate();
              }}
            >
              {correction ? 'Save correction' : 'Save attendance'}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
