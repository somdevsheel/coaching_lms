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
  PageHeader,
  StatusBadge,
  Textarea,
} from '@/components/ui';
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
    <div className="grid grid-cols-[140px_1fr] gap-2 py-1.5 text-sm">
      <dt className="muted">{label}</dt>
      <dd>{value || '—'}</dd>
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
      <PageHeader
        title={fullName(p)}
        description={`Student ID ${s.studentCode}`}
        actions={<StatusBadge status={s.status} />}
      />
      {created && (
        <div className="mb-4">
          <Notice>
            Admission created. An invitation to set a password was sent to the student.
          </Notice>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Profile" className="lg:col-span-2">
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
          <Card title="Admission status">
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
                      variant={st === 'WITHDRAWN' || st === 'SUSPENDED' ? 'danger' : 'secondary'}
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
            {history.data && (
              <ol className="mt-5 space-y-2 border-t border-[var(--border)] pt-4 text-sm">
                {history.data.map((h) => (
                  <li key={h.id}>
                    <StatusBadge status={h.toStatus} />{' '}
                    <span className="muted">{formatDateTime(h.createdAt)}</span>
                    {h.reason && <p className="muted text-xs">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
        <Card title="Batches & courses">
          <ul className="space-y-1 text-sm">
            {s.batches.map((b) => (
              <li key={b.batch.id}>
                Batch: {b.batch.name} ({b.batch.code})
              </li>
            ))}
            {s.enrollments.map((e) => (
              <li key={e.id}>
                Course: {e.course.title} <StatusBadge status={e.status} />
              </li>
            ))}
            {!s.batches.length && !s.enrollments.length && (
              <li className="muted">Not enrolled yet.</li>
            )}
          </ul>
        </Card>
        <Card title="Parents / guardians">
          {s.guardians.length ? (
            <ul className="space-y-2 text-sm">
              {s.guardians.map((g) => (
                <li key={g.id}>
                  <span className="font-medium">{g.name}</span> ({g.relation}) · {g.phone}
                  {g.isEmergencyContact && <span className="muted"> · emergency contact</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted text-sm">None recorded.</p>
          )}
        </Card>
        <Card title="Applications">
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
          <Card title="Internal notes" className="lg:col-span-3">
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
            <ul className="space-y-2 text-sm">
              {notes.data.map((n) => (
                <li key={n.id}>
                  <span className="muted text-xs">{formatDateTime(n.createdAt)}</span>
                  <p>{n.body}</p>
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
