'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { PERMISSIONS, type Paginated } from '@cip/shared-types';
import { Card, PageHeader, Stat, StatusBadge, Table } from '@/components/ui';
import { SessionsList } from '@/components/sessions-list';
import { useAuth } from '@/lib/auth';
import { api, formatDate, instituteDate } from '@/lib/api';
import { can } from '@/lib/nav';
import { fullName } from '@/lib/hooks';

function useTotal(path: string, query: Record<string, string> = {}, enabled = true) {
  return useQuery({
    queryKey: ['total', path, query],
    queryFn: () =>
      api.get<Paginated<unknown>>(path, { pageSize: 1, ...query }).then((r) => r.total),
    enabled,
  });
}

function StaffDashboard() {
  const { user } = useAuth();
  const canStudents = can(user, PERMISSIONS.STUDENTS_READ);
  const totalStudents = useTotal('/students', {}, canStudents);
  const activeStudents = useTotal('/students', { status: 'ACTIVE' }, canStudents);
  const pending = useTotal('/students', { status: 'APPLICATION_SUBMITTED' }, canStudents);
  const teachers = useTotal('/teachers', {}, can(user, PERMISSIONS.TEACHERS_READ));
  const batches = useTotal('/batches', { status: 'ACTIVE' }, can(user, PERMISSIONS.BATCHES_READ));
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
  const show = (q: { data?: number; isLoading: boolean }) => (q.isLoading ? '…' : (q.data ?? '—'));
  const today = instituteDate();

  return (
    <>
      <PageHeader
        title="Institute overview"
        description="Live figures from the institute database."
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        {canStudents && (
          <Stat label="Students (all)" value={show(totalStudents)} href="/students" />
        )}
        {canStudents && (
          <Stat
            label="Active students"
            value={show(activeStudents)}
            href="/students?status=ACTIVE"
          />
        )}
        {canStudents && (
          <Stat
            label="Applications to review"
            value={show(pending)}
            href="/students?status=APPLICATION_SUBMITTED"
          />
        )}
        {can(user, PERMISSIONS.TEACHERS_READ) && (
          <Stat label="Teachers" value={show(teachers)} href="/teachers" />
        )}
        {can(user, PERMISSIONS.BATCHES_READ) && (
          <Stat label="Active batches" value={show(batches)} href="/batches" />
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {can(user, PERMISSIONS.TIMETABLE_READ) && (
          <Card
            title="Today's classes"
            actions={
              <Link className="text-sm text-brand-600" href="/timetable">
                Timetable →
              </Link>
            }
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
            actions={
              <Link className="text-sm text-brand-600" href="/students">
                All students →
              </Link>
            }
          >
            {recent.data && (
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
            )}
          </Card>
        )}
      </div>
    </>
  );
}

function LearnerOrTeacherDashboard({ teacher }: { teacher: boolean }) {
  const { user } = useAuth();
  const today = instituteDate();
  return (
    <>
      <PageHeader
        title={`Welcome, ${user?.firstName}`}
        description={
          teacher ? 'Your teaching schedule at a glance.' : 'Your classes and learning at a glance.'
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Today">
          <SessionsList fromDate={today} toDate={today} emptyText="No classes today." />
        </Card>
        <Card
          title="Next 7 days"
          actions={
            <Link className="text-sm text-brand-600" href="/my/timetable">
              Full timetable →
            </Link>
          }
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
  return <LearnerOrTeacherDashboard teacher={user.type === 'TEACHER'} />;
}
