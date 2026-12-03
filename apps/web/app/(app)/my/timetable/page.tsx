'use client';

import { useState } from 'react';
import { Button, Card, PageHeader } from '@/components/ui';
import { SessionsList } from '@/components/sessions-list';
import { instituteDate } from '@/lib/api';

export default function MyTimetablePage() {
  const [offset, setOffset] = useState(0);
  return (
    <>
      <PageHeader title="My timetable" description="Times shown in IST." />
      <div className="mb-4 flex gap-2">
        <Button variant="secondary" disabled={offset <= -28} onClick={() => setOffset(offset - 7)}>
          ← Earlier
        </Button>
        <Button variant="secondary" onClick={() => setOffset(0)}>
          Today
        </Button>
        <Button variant="secondary" onClick={() => setOffset(offset + 7)}>
          Later →
        </Button>
      </div>
      <Card>
        <SessionsList
          fromDate={instituteDate(offset)}
          toDate={instituteDate(offset + 6)}
          emptyText="No classes in this period."
        />
      </Card>
    </>
  );
}
