'use client';

import { useState } from 'react';
import { Card, PageHeader, RangeNav, Toolbar } from '@/components/ui';
import { SessionsList } from '@/components/sessions-list';
import { formatDateTime, instituteDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const short = (d: string, year = false) =>
  formatDateTime(`${d}T12:00:00+05:30`, {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });

export default function MyTimetablePage() {
  const { user } = useAuth();
  const [offset, setOffset] = useState(0);
  const from = instituteDate(offset);
  const to = instituteDate(offset + 6);
  return (
    <>
      <PageHeader
        eyebrow="My space"
        title="My timetable"
        description={
          user?.type === 'TEACHER'
            ? 'Classes you teach over the next seven days. Online classes open 15 minutes before start.'
            : 'Your classes for the next seven days. Online classes open 15 minutes before start.'
        }
      />
      <Toolbar>
        <RangeNav
          label={`${short(from)} – ${short(to, true)}`}
          onPrev={() => setOffset(offset - 7)}
          onNext={() => setOffset(offset + 7)}
          onToday={() => setOffset(0)}
        />
      </Toolbar>
      <Card>
        <SessionsList fromDate={from} toDate={to} emptyText="No classes in this period." />
      </Card>
    </>
  );
}
