'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PERMISSIONS, STUDENT_STATUS_TRANSITIONS, type StudentStatus } from '@cip/shared-types';
import {
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Notice,
  StatusBadge,
  Textarea,
  Avatar,
  BackLink,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { StudentDocuments } from '@/components/student-documents';
import { api, errorMessage, formatDate, formatDateTime } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface StudentDetail {
  id: string;
  studentCode: string;
  status: StudentStatus;
  admissionDate: string | null;
  previousSchool: string | null;
  highestQualification: string | null;
  user: {
    email: string | null;
    phone: string | null;
    status: string;
    lastLoginAt: string | null;
    profile: {
      firstName: string;
      lastName: string;
      dateOfBirth: string | null;
      addressLine1: string | null;
      city: string | null;
      state: string | null;
      postalCode: string | null;
    };
  };
  guardians: {
    id: string;
    name: string;
    relation: string;
    phone: string;
    email: string | null;
    isEmergencyContact: boolean;
  }[];
  admissions: {
    id: string;
    applicationNo: string;
    appliedAt: string;
    decidedAt: string | null;
    course: { title: string } | null;
    batch: { name: string } | null;
  }[];
  enrollments: { id: string; status: string; course: { code: string; title: string } }[];
  batches: { batch: { id: string; code: string; name: string } }[];
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 border-b border-[var(--border)] py-2.5 text-sm last:border-0">
      <dt className="muted">{label}</dt>
      <dd className="min-w-0 break-words font-medium">
        {value || <span className="muted font-normal">—</span>}
      </dd>
    </div>
  );
}

function StudentDetailView() {
  const { id } = useParams<{ id: string }>();
  const created = useSearchParams().get('created');
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['student', id],
    queryFn: () => api.get<StudentDetail>(`/students/${id}`),
  });
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const changeStatus = useMutation({
    mutationFn: (status: StudentStatus) =>
      api.post(`/students/${id}/status`, { status, reason: reason || undefined }),
    onSuccess: () => {
      setReason('');
      qc.invalidateQueries({ queryKey: ['student', id] });
      qc.invalidateQueries({ queryKey: ['student-history', id] });
    },
  });
  const history = useQuery({
    queryKey: ['student-history', id],
    queryFn: () =>
      api.get<
        {
          id: string;
          fromStatus: string | null;
          toStatus: string;
          reason: string | null;
          createdAt: string;
        }[]
      >(`/students/${id}/status-history`),
    enabled: can(user, PERMISSIONS.ADMISSIONS_READ),
  });
  const notes = useQuery({
    queryKey: ['student-notes', id],
    queryFn: () =>
      api.get<{ id: string; body: string; createdAt: string }[]>(`/students/${id}/notes`),
    enabled: can(user, PERMISSIONS.STUDENTS_READ),
  });
  const addNote = useMutation({
    mutationFn: () => api.post(`/students/${id}/notes`, { body: note }),
    onSuccess: () => {
      setNote('');
      qc.invalidateQueries({ queryKey: ['student-notes', id] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data!;
  const next = STUDENT_STATUS_TRANSITIONS[s.status];
  const p = s.user.profile;

  return (
    <>
      <BackLink href="/students">All students</BackLink>
      <section className="surface shadow-card mb-6 overflow-hidden rounded-2xl border">
        <div className="brand-gradient h-20 sm:h-24" aria-hidden />
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pb-5 sm:px-6">
          <div className="flex min-w-0 items-start gap-4">
            <span className="-mt-8 rounded-full bg-[var(--surface)] ring-4 ring-[var(--surface)]">
              <Avatar name={fullName(p)} size="lg" />
            </span>
            <div className="min-w-0 pt-3">
              <h1 className="truncate text-2xl font-semibold tracking-tight">{fullName(p)}</h1>
              <p className="muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-mono">{s.studentCode}</span>
                {s.user.email && (
                  <span className="inline-flex items-center gap-1">
                    <Icon name="mail" size={14} />
                    {s.user.email}
                  </span>
                )}
                {s.user.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Icon name="phone" size={14} />
                    {s.user.phone}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="pt-4">
            <StatusBadge status={s.status} />
          </div>
        </div>
      </section>
      {created && (
        <div className="mb-4">
          <Notice>
            Admission created. An invitation to set a password was sent to the student.
          </Notice>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Profile" icon="user" className="lg:col-span-2">
          <dl>
            <Row label="Email" value={s.user.email} />
            <Row label="Mobile" value={s.user.phone} />
            <Row label="Date of birth" value={formatDate(p.dateOfBirth)} />
            <Row
              label="Address"
              value={[p.addressLine1, p.city, p.state, p.postalCode].filter(Boolean).join(', ')}
            />
            <Row label="Previous school" value={s.previousSchool} />
            <Row label="Qualification" value={s.highestQualification} />
            <Row label="Admission date" value={formatDate(s.admissionDate)} />
            <Row label="Account" value={<StatusBadge status={s.user.status} />} />
            <Row
              label="Last sign-in"
              value={s.user.lastLoginAt ? formatDateTime(s.user.lastLoginAt) : 'Never'}
            />
          </dl>
        </Card>
        {can(user, PERMISSIONS.ADMISSIONS_MANAGE) && (
          <Card title="Admission status" icon="shield">
            {next.length === 0 ? (
              <p className="muted text-sm">No further status changes are possible.</p>
            ) : (
              <div className="space-y-3">
                <Input
                  label="Reason (optional)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  {next.map((st) => (
                    <Button
                      key={st}
                      variant="secondary"
                      className={
                        st === 'WITHDRAWN' || st === 'SUSPENDED'
                          ? 'text-red-600 hover:!bg-red-50 dark:text-red-400 dark:hover:!bg-red-500/10'
                          : undefined
                      }
                      loading={changeStatus.isPending && changeStatus.variables === st}
                      onClick={() => {
                        if (
                          (st === 'WITHDRAWN' || st === 'SUSPENDED') &&
                          !confirm(`Mark this student as ${st.toLowerCase()}?`)
                        )
                          return;
                        changeStatus.mutate(st);
                      }}
                    >
                      Move to {st.replace(/_/g, ' ').toLowerCase()}
                    </Button>
                  ))}
                </div>
                {changeStatus.error && <ErrorState message={errorMessage(changeStatus.error)} />}
              </div>
            )}
            {!!history.data?.length && (
              <div className="mt-5 border-t border-[var(--border)] pt-4">
                <p className="muted mb-3 text-xs font-semibold uppercase tracking-wider">History</p>
                <ol className="relative space-y-4 border-l border-[var(--border)] pl-5 text-sm">
                  {history.data.map((h) => (
                    <li key={h.id} className="relative">
                      <span
                        aria-hidden
                        className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand-500 ring-4 ring-[var(--surface)]"
                      />
                      <StatusBadge status={h.toStatus} />
                      <p className="muted mt-1 text-xs">{formatDateTime(h.createdAt)}</p>
                      {h.reason && <p className="mt-0.5 text-xs">{h.reason}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </Card>
        )}
        <Card title="Batches & courses" icon="layers">
          <ul className="space-y-3 text-sm">
            {s.batches.map((b) => (
              <li key={b.batch.id} className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                  <Icon name="layers" size={15} />
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block font-medium">{b.batch.name}</span>
                  <span className="muted block font-mono text-xs">Batch · {b.batch.code}</span>
                </span>
              </li>
            ))}
            {s.enrollments.map((e) => (
              <li key={e.id} className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Icon name="book" size={15} />
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block font-medium">{e.course.title}</span>
                  <span className="muted block text-xs">Course enrolment</span>
                </span>
                <StatusBadge status={e.status} />
              </li>
            ))}
            {!s.batches.length && !s.enrollments.length && (
              <li className="muted">Not enrolled yet.</li>
            )}
          </ul>
        </Card>
        <Card title="Parents / guardians" icon="users">
          {s.guardians.length ? (
            <ul className="space-y-3 text-sm">
              {s.guardians.map((g) => (
                <li key={g.id} className="flex items-center gap-3">
                  <Avatar name={g.name} size="sm" />
                  <span className="min-w-0 leading-tight">
                    <span className="block font-medium">
                      {g.name} <span className="muted font-normal">· {g.relation}</span>
                    </span>
                    <span className="muted block text-xs">
                      {g.phone}
                      {g.isEmergencyContact && ' · emergency contact'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm">None recorded.</p>
          )}
        </Card>
        <Card title="Applications" icon="clipboard">
          {!s.admissions.length && <p className="muted text-sm">No applications on record.</p>}
          <ul className="space-y-2 text-sm">
            {s.admissions.map((a) => (
              <li key={a.id}>
                <span className="font-mono text-xs">{a.applicationNo}</span> ·{' '}
                {a.course?.title ?? 'No course'} · applied {formatDate(a.appliedAt)}
                {a.decidedAt && ` · decided ${formatDate(a.decidedAt)}`}
              </li>
            ))}
          </ul>
        </Card>
        <StudentDocuments studentId={id} canManage={can(user, PERMISSIONS.STUDENTS_UPDATE)} />
        {notes.data && (
          <Card
            title="Internal notes"
            icon="pencil"
            description="Visible to staff only."
            className="lg:col-span-3"
          >
            {can(user, PERMISSIONS.STUDENTS_UPDATE) && (
              <form
                className="mb-4 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addNote.mutate();
                }}
              >
                <Textarea
                  label="Add a note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={!note.trim()}
                  loading={addNote.isPending}
                >
                  Save note
                </Button>
              </form>
            )}
            <ul className="space-y-3 text-sm">
              {notes.data.map((n) => (
                <li key={n.id} className="surface-2 border-theme rounded-lg border px-3 py-2.5">
                  <p className="whitespace-pre-line">{n.body}</p>
                  <span className="muted mt-1 block text-xs">{formatDateTime(n.createdAt)}</span>
                </li>
              ))}
              {!notes.data.length && <li className="muted">No notes.</li>}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

export default function StudentPage() {
  return (
    <Suspense>
      <StudentDetailView />
    </Suspense>
  );
}
