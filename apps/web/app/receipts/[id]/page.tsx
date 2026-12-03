'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Button, ErrorState, Loading } from '@/components/ui';
import { api, errorMessage, formatDateTime, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Receipt {
  receiptNo: string;
  amountPaise: number;
  refundedPaise: number;
  method: string;
  reference: string | null;
  paidAt: string;
  invoice: { invoiceNo: string; title: string; totalPaise: number; paidPaise: number };
  student: {
    studentCode: string;
    user: { profile: { firstName: string; lastName: string } | null };
  };
  institute: {
    name: string;
    legalName: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    gstin: string | null;
  } | null;
}

/** Printable payment receipt (outside the app shell so it prints cleanly). */
export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=/receipts/${id}`);
  }, [loading, user, router, id]);
  const q = useQuery({
    queryKey: ['receipt', id],
    enabled: Boolean(user),
    queryFn: () => api.get<Receipt>(`/payments/${id}`),
  });
  if (loading || q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  if (!q.data) return null;
  const r = q.data;
  const inst = r.institute;
  return (
    <main className="mx-auto max-w-2xl p-8 print:p-0">
      <div className="mb-6 flex justify-between print:hidden">
        <Button variant="secondary" onClick={() => router.back()}>
          ← Back
        </Button>
        <Button onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      <article className="surface rounded-xl border p-8 print:border-0">
        <header className="mb-6 border-b pb-4">
          <h1 className="text-xl font-semibold">{inst?.legalName ?? inst?.name}</h1>
          {inst?.address && <p className="muted text-sm">{inst.address}</p>}
          <p className="muted text-sm">
            {[inst?.phone, inst?.email].filter(Boolean).join(' · ')}
            {inst?.gstin ? ` · GSTIN ${inst.gstin}` : ''}
          </p>
        </header>
        <h2 className="mb-4 text-lg font-semibold">Payment receipt</h2>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          <dt className="muted">Receipt no.</dt>
          <dd className="font-mono">{r.receiptNo}</dd>
          <dt className="muted">Date</dt>
          <dd>{formatDateTime(r.paidAt)}</dd>
          <dt className="muted">Received from</dt>
          <dd>
            {r.student.user.profile?.firstName} {r.student.user.profile?.lastName} (
            {r.student.studentCode})
          </dd>
          <dt className="muted">Towards</dt>
          <dd>
            {r.invoice.invoiceNo} — {r.invoice.title}
          </dd>
          <dt className="muted">Method</dt>
          <dd>
            {r.method.replace('_', ' ').toLowerCase()}
            {r.reference ? ` (${r.reference})` : ''}
          </dd>
          <dt className="muted">Amount</dt>
          <dd className="text-lg font-semibold">{formatInr(r.amountPaise)}</dd>
          {r.refundedPaise > 0 && (
            <>
              <dt className="muted">Refunded</dt>
              <dd>{formatInr(r.refundedPaise)}</dd>
            </>
          )}
          <dt className="muted">Invoice balance</dt>
          <dd>{formatInr(Math.max(0, r.invoice.totalPaise - r.invoice.paidPaise))}</dd>
        </dl>
        <p className="muted mt-8 text-xs">This is a computer-generated receipt.</p>
      </article>
    </main>
  );
}
