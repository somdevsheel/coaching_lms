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
  Input,
  Loading,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Table,
} from '@/components/ui';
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
      <PageHeader
        title={b.name}
        description={`${b.code} · ${b.course.title} · ${formatDate(b.startDate)} – ${formatDate(b.endDate)}${b.classroom ? ` · ${b.classroom.name}` : ''}`}
        actions={<StatusBadge status={b.status} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          title={`Students (${b._count.students}${b.capacity ? ` / ${b.capacity}` : ''})`}
          className="lg:col-span-2"
        >
          {canAssignStudents && (
            <div className="mb-4 space-y-2">
              <Input
                label="Add student"
                placeholder="Search admitted students by name or ID"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
              {candidates.data && (
                <ul className="divide-y divide-[var(--border)] text-sm">
                  {candidates.data.map((s) => (
                    <li key={s.id} className="flex items-center justify-between py-2">
                      <span>
                        {fullName(s.user.profile)} <span className="muted">({s.studentCode})</span>
                      </span>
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
            <EmptyState title="No students in this batch" />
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
                  { header: 'Name', cell: (r) => fullName(r.student.user.profile) },
                  { header: 'ID', cell: (r) => r.student.studentCode },
                  { header: 'Joined', cell: (r) => formatDate(r.joinedAt) },
                  { header: 'Status', cell: (r) => <StatusBadge status={r.student.status} /> },
                  ...(canAssignStudents
                    ? [
                        {
                          header: '',
                          cell: (r: RosterRow) => (
                            <Button
                              variant="ghost"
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
          <Card title="Teachers">
            <ul className="space-y-2 text-sm">
              {b.teachers.map((t) => (
                <li key={t.id} className="flex items-center justify-between">
                  <span>
                    {fullName(t.teacher.user.profile)}
                    {t.subject ? ` · ${t.subject.name}` : ''}
                    {t.isPrimary ? ' (primary)' : ''}
                  </span>
                  {can(user, PERMISSIONS.TEACHERS_ASSIGN) && (
                    <Button variant="ghost" onClick={() => removeTeacher.mutate(t.id)}>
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
          <Card title="Upcoming classes (14 days)">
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
