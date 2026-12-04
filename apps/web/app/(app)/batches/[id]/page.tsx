'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS, type Paginated } from '@cip/shared-types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Table,
  BackLink,
  Person,
  ProgressBar,
  SearchField,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { useOptions } from '@/components/options';
import { SessionsList } from '@/components/sessions-list';
import { api, errorMessage, formatDate, instituteDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName, useList } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface Batch {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate: string;
  endDate: string | null;
  capacity: number | null;
  course: { id: string; title: string };
  classroom: { name: string } | null;
  teachers: {
    id: string;
    isPrimary: boolean;
    subject: { name: string } | null;
    teacher: { id: string; user: { profile: { firstName: string; lastName: string } } };
  }[];
  _count: { students: number };
}
interface RosterRow {
  joinedAt: string;
  student: {
    id: string;
    studentCode: string;
    status: string;
    user: {
      email: string | null;
      phone: string | null;
      profile: { firstName: string; lastName: string };
    };
  };
}
interface StudentOption {
  id: string;
  studentCode: string;
  user: { profile: { firstName: string; lastName: string } };
}

export default function BatchDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['batch', id], queryFn: () => api.get<Batch>(`/batches/${id}`) });
  const roster = useList<RosterRow>(`/batches/${id}/students`);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['batch', id] });
    qc.invalidateQueries({ queryKey: [`/batches/${id}/students`] });
  };

  const canAssignStudents = can(user, PERMISSIONS.BATCHES_ASSIGN_STUDENTS);
  const [studentSearch, setStudentSearch] = useState('');
  const candidates = useQuery({
    queryKey: ['batch-candidates', studentSearch],
    enabled: canAssignStudents && studentSearch.length >= 2,
    queryFn: async () => {
      const [admitted, active] = await Promise.all(
        ['ADMITTED', 'ACTIVE'].map((status) =>
          api.get<Paginated<StudentOption>>('/students', {
            search: studentSearch,
            status,
            pageSize: 10,
          }),
        ),
      );
      return [...admitted.items, ...active.items];
    },
  });
  const addStudent = useMutation({
    mutationFn: (sid: string) => api.post(`/batches/${id}/students`, { studentIds: [sid] }),
    onSuccess: refresh,
  });
  const removeStudent = useMutation({
    mutationFn: (sid: string) => api.delete(`/batches/${id}/students/${sid}`),
    onSuccess: refresh,
  });

  const teachers = useOptions('/teachers', {}, can(user, PERMISSIONS.TEACHERS_ASSIGN));
  const subjects = useOptions('/subjects', {}, can(user, PERMISSIONS.TEACHERS_ASSIGN));
  const [assignTeacher, setAssignTeacher] = useState({ teacherId: '', subjectId: '' });
  const addTeacher = useMutation({
    mutationFn: () =>
      api.post(`/batches/${id}/teachers`, {
        teacherId: assignTeacher.teacherId,
        subjectId: assignTeacher.subjectId || undefined,
      }),
    onSuccess: () => {
      setAssignTeacher({ teacherId: '', subjectId: '' });
      refresh();
    },
  });
  const removeTeacher = useMutation({
    mutationFn: (aid: string) => api.delete(`/batches/${id}/teachers/${aid}`),
    onSuccess: refresh,
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const b = q.data!;

  return (
    <>
      <BackLink href={user?.type === 'TEACHER' ? '/my/batches' : '/batches'}>
        {user?.type === 'TEACHER' ? 'My batches' : 'All batches'}
      </BackLink>
      <PageHeader
        eyebrow={b.code}
        title={b.name}
        description={b.course.title}
        actions={<StatusBadge status={b.status} />}
      />
      <div className="surface shadow-card mb-6 grid divide-y divide-[var(--border)] rounded-2xl border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {[
          {
            icon: 'users' as const,
            label: 'Students',
            value: (
              <span>
                {b._count.students}
                {b.capacity ? (
                  <span className="muted text-sm font-normal"> / {b.capacity} seats</span>
                ) : null}
              </span>
            ),
            extra: b.capacity ? (
              <ProgressBar
                value={(b._count.students / b.capacity) * 100}
                tone={b._count.students >= b.capacity ? 'red' : 'blue'}
                className="mt-2"
                label="Seats filled"
              />
            ) : null,
          },
          { icon: 'presentation' as const, label: 'Teachers', value: b.teachers.length },
          { icon: 'mapPin' as const, label: 'Classroom', value: b.classroom?.name ?? '—' },
          {
            icon: 'calendar' as const,
            label: 'Runs',
            value: (
              <span className="text-base">
                {formatDate(b.startDate)} – {b.endDate ? formatDate(b.endDate) : 'ongoing'}
              </span>
            ),
          },
        ].map((f) => (
          <div key={f.label} className="p-4 sm:p-5">
            <p className="muted flex items-center gap-1.5 text-xs font-medium">
              <Icon name={f.icon} size={14} />
              {f.label}
            </p>
            <div className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums">
              {f.value}
            </div>
            {f.extra}
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          title="Students"
          icon="graduation"
          description={`${b._count.students} enrolled`}
          className="lg:col-span-2"
        >
          {canAssignStudents && (
            <div className="mb-4 space-y-2">
              <SearchField
                label="Add student"
                placeholder="Add a student: search admitted students by name or ID"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
              {candidates.data && (
                <ul className="divide-y divide-[var(--border)] text-sm">
                  {candidates.data.map((s) => (
                    <li key={s.id} className="flex items-center justify-between py-2">
                      <Person size="sm" name={fullName(s.user.profile)} sub={s.studentCode} />
                      <Button
                        variant="secondary"
                        loading={addStudent.isPending && addStudent.variables === s.id}
                        onClick={() => addStudent.mutate(s.id)}
                      >
                        Add
                      </Button>
                    </li>
                  ))}
                  {!candidates.data.length && (
                    <li className="muted py-2">No admitted students match.</li>
                  )}
                </ul>
              )}
              {addStudent.error && <ErrorState message={errorMessage(addStudent.error)} />}
            </div>
          )}
          {roster.isLoading ? (
            <Loading />
          ) : roster.error ? (
            <ErrorState message={errorMessage(roster.error)} />
          ) : !roster.data?.items.length ? (
            <EmptyState icon="graduation" title="No students in this batch" />
          ) : (
            <>
              <Table
                rows={roster.data.items}
                rowKey={(r) => r.student.id}
                rowHref={
                  can(user, PERMISSIONS.STUDENTS_READ)
                    ? (r) => `/students/${r.student.id}`
                    : undefined
                }
                columns={[
                  {
                    header: 'Student',
                    cell: (r) => (
                      <Person name={fullName(r.student.user.profile)} sub={r.student.studentCode} />
                    ),
                  },
                  { header: 'Joined', cell: (r) => formatDate(r.joinedAt) },
                  { header: 'Status', cell: (r) => <StatusBadge status={r.student.status} /> },
                  ...(canAssignStudents
                    ? [
                        {
                          header: '',
                          cell: (r: RosterRow) => (
                            <Button
                              variant="ghost"
                              className="!px-2 text-xs text-red-600 dark:text-red-400"
                              onClick={() =>
                                confirm('Remove from batch?') && removeStudent.mutate(r.student.id)
                              }
                            >
                              Remove
                            </Button>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
              <Pagination
                page={roster.page}
                pageSize={roster.pageSize}
                total={roster.data.total}
                onPage={roster.setPage}
              />
            </>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Teachers" icon="presentation">
            <ul className="space-y-3 text-sm">
              {b.teachers.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2">
                  <Person
                    name={fullName(t.teacher.user.profile)}
                    sub={`${t.subject?.name ?? 'All subjects'}${t.isPrimary ? ' · primary' : ''}`}
                  />
                  {can(user, PERMISSIONS.TEACHERS_ASSIGN) && (
                    <Button
                      variant="ghost"
                      className="!px-2 text-xs text-red-600 dark:text-red-400"
                      onClick={() => removeTeacher.mutate(t.id)}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
              {!b.teachers.length && <li className="muted">No teachers assigned.</li>}
            </ul>
            {can(user, PERMISSIONS.TEACHERS_ASSIGN) && (
              <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                <Select
                  label="Teacher"
                  placeholder="Select"
                  options={teachers.data ?? []}
                  value={assignTeacher.teacherId}
                  onChange={(e) =>
                    setAssignTeacher({ ...assignTeacher, teacherId: e.target.value })
                  }
                />
                <Select
                  label="Subject"
                  placeholder="All subjects"
                  options={subjects.data ?? []}
                  value={assignTeacher.subjectId}
                  onChange={(e) =>
                    setAssignTeacher({ ...assignTeacher, subjectId: e.target.value })
                  }
                />
                <Button
                  disabled={!assignTeacher.teacherId}
                  loading={addTeacher.isPending}
                  onClick={() => addTeacher.mutate()}
                >
                  Assign
                </Button>
                {addTeacher.error && <ErrorState message={errorMessage(addTeacher.error)} />}
              </div>
            )}
          </Card>
          <Card title="Upcoming classes" description="Next 14 days" icon="calendar">
            <SessionsList
              fromDate={instituteDate()}
              toDate={instituteDate(14)}
              path={user?.type === 'STAFF' ? '/timetable' : '/timetable/me'}
              query={{ batchId: id }}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
