'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  Notice,
  PageHeader,
  Stat,
  StatusBadge,
} from '@/components/ui';
import { api, errorMessage, formatDate, formatDateTime, formatInr } from '@/lib/api';
import { openCheckout, type CheckoutOptions } from '@/lib/razorpay';
import type { InvoiceRow } from '@/lib/types';

interface Mine {
  onlinePayments: boolean;
  totals: { billedPaise: number; paidPaise: number; duePaise: number; overduePaise: number };
  invoices: InvoiceRow[];
}

export default function MyFeesPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-fees'], queryFn: () => api.get<Mine>('/fees/me') });
  const [message, setMessage] = useState<string | null>(null);
  const pay = useMutation({
    mutationFn: async (invoiceId: string) => {
      setMessage(null);
      const options = await api.post<CheckoutOptions>(`/invoices/${invoiceId}/pay`);
      const result = await openCheckout(options);
      return api.post<{ status: 'paid' | 'pending'; message?: string; receiptNo?: string }>(
        '/payments/razorpay/verify',
        result,
      );
    },
    onSuccess: (r) => {
      setMessage(
        r.status === 'paid'
          ? `Payment successful. Receipt ${r.receiptNo}.`
          : (r.message ?? 'Payment pending.'),
      );
      void qc.invalidateQueries({ queryKey: ['my-fees'] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const d = q.data!;
  return (
    <>
      <PageHeader title="Fees" description="Your invoices, payments and receipts." />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Total billed" value={formatInr(d.totals.billedPaise)} />
        <Stat label="Paid" value={formatInr(d.totals.paidPaise)} />
        <Stat label="Due" value={formatInr(d.totals.duePaise)} />
        <Stat label="Overdue" value={formatInr(d.totals.overduePaise)} />
      </div>
      {message && (
        <div className="mb-4">
          <Notice>{message}</Notice>
        </div>
      )}
      {pay.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(pay.error)} />
        </div>
      )}
      {!d.onlinePayments && d.totals.duePaise > 0 && (
        <div className="mb-4">
          <Notice tone="info">
            Online payment is not available. Please pay at the institute office.
          </Notice>
        </div>
      )}
      {d.invoices.length === 0 ? (
        <EmptyState title="No invoices" />
      ) : (
        <div className="space-y-4">
          {d.invoices.map((inv) => (
            <Card
              key={inv.id}
              title={inv.title}
              actions={
                inv.overdue ? (
                  <Badge color="red">overdue</Badge>
                ) : (
                  <StatusBadge status={inv.status} />
                )
              }
            >
              <div className="flex flex-wrap items-end justify-between gap-4 text-sm">
                <div className="space-y-1">
                  <p className="muted font-mono text-xs">{inv.invoiceNo}</p>
                  <p>
                    Total {formatInr(inv.totalPaise)} · paid {formatInr(inv.paidPaise)} · due by{' '}
                    {formatDate(inv.dueDate)}
                  </p>
                  {inv.payments?.map((p) => (
                    <p key={p.id} className="muted text-xs">
                      <Link href={`/receipts/${p.id}`} className="text-brand-600 underline">
                        {p.receiptNo}
                      </Link>{' '}
                      · {formatInr(p.amountPaise)} on {formatDateTime(p.paidAt)}
                    </p>
                  ))}
                </div>
                {inv.balancePaise > 0 && d.onlinePayments && (
                  <Button
                    loading={pay.isPending && pay.variables === inv.id}
                    disabled={pay.isPending}
                    onClick={() => pay.mutate(inv.id)}
                  >
                    Pay {formatInr(inv.balancePaise)}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
