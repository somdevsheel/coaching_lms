'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, PageHeader } from '@/components/ui';
import { SessionsList } from '@/components/sessions-list';
import { instituteDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function AttendancePage() {
  const { user } = useAuth();
  const [offset, setOffset] = useState(0);
  const teacher = user?.type === 'TEACHER';
  return (
    <>
      <PageHeader
        title="Attendance"
        description={
          teacher
            ? 'Take attendance from 15 minutes before a class until 48 hours after it ends.'
            : 'Open any class to review or correct its attendance.'
        }
      />
      <div className="mb-4 flex gap-2">
        <Button variant="secondary" onClick={() => setOffset(offset - 7)}>
          ← Earlier
        </Button>
        <Button variant="secondary" onClick={() => setOffset(0)}>
          This week
        </Button>
        <Button variant="secondary" disabled={offset >= 0} onClick={() => setOffset(offset + 7)}>
          Later →
        </Button>
      </div>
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
                className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5"
              >
                Attendance
              </Link>
            )
          }
        />
      </Card>
    </>
  );
}
