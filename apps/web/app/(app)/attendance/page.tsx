'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Card, PageHeader, RangeNav, Toolbar } from '@/components/ui';
import { Icon } from '@/components/icons';
import { SessionsList } from '@/components/sessions-list';
import { formatDateTime, instituteDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const short = (d: string, year = false) =>
  formatDateTime(`${d}T12:00:00+05:30`, {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });

export default function AttendancePage() {
  const { user } = useAuth();
  const [offset, setOffset] = useState(0);
  const teacher = user?.type === 'TEACHER';
  return (
    <>
      <PageHeader
        eyebrow="Teaching"
        title="Attendance"
        description={
          teacher
            ? 'Take attendance from 15 minutes before a class until 48 hours after it ends.'
            : 'Open any class to review or correct its attendance.'
        }
      />
      <Toolbar>
        <RangeNav
          label={`${short(instituteDate(offset - 6))} – ${short(instituteDate(offset), true)}`}
          onPrev={() => setOffset(offset - 7)}
          onNext={() => setOffset(offset + 7)}
          nextDisabled={offset >= 0}
          onToday={() => setOffset(0)}
          todayLabel="This week"
        />
      </Toolbar>
      <Card>
        <SessionsList
          path={teacher ? '/timetable/me' : '/timetable'}
          fromDate={instituteDate(offset - 6)}
          toDate={instituteDate(offset)}
          emptyText="No classes in this period."
          action={(s) =>
            s.status === 'CANCELLED' ? null : (
              <Link
                href={`/attendance/${s.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-500/10 dark:text-brand-200 dark:hover:bg-brand-500/20"
              >
                <Icon name="checkCircle" size={14} />
                {!teacher
                  ? 'Review'
                  : Date.now() >= new Date(s.startsAt).getTime() - 15 * 60_000 &&
                      Date.now() <= new Date(s.endsAt).getTime() + 48 * 3_600_000
                    ? 'Take attendance'
                    : 'View'}
              </Link>
            )
          }
        />
      </Card>
    </>
  );
}
