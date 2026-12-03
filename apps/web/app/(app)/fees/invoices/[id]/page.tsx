'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Select,
  StatusBadge,
} from '@/components/ui';
import { api, errorMessage, formatDate, formatDateTime, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/nav';
import type { InvoiceRow, PaymentRow } from '@/lib/types';

const METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI (to institute account)' },
  { value: 'CARD', label: 'Card (POS machine)' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer (NEFT/IMPS/RTGS)' },
  { value: 'CHEQUE', label: 'Cheque' },
];

function RefundForm({ p, onDone }: { p: PaymentRow; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () =>
      api.post(`/payments/${p.id}/refunds`, {
        amountPaise: Math.round(Number(amount) * 100),
        reason,
      }),
    onSuccess: onDone,
  });
  return (
    <div className="mt-2 grid gap-2 rounded-lg border p-3 sm:grid-cols-[9rem_1fr_auto] sm:items-end">
      <Input
        label={`Amount (max ${formatInr(p.amountPaise - p.refundedPaise)})`}
        type="number"
        min={0}
        step="0.01"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button
        variant="danger"
        loading={m.isPending}
        disabled={!amount || reason.length < 3}
        onClick={() => m.mutate()}
      >
        Refund
      </Button>
      {m.error && <p className="text-xs text-red-600 sm:col-span-3">{errorMessage(m.error)}</p>}
      {p.method === 'RAZORPAY' && (
        <p className="muted text-xs sm:col-span-3">
          The money goes back to the original payment method via Razorpay.
        </p>
      )}
    </div>
  );
}

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api.get<InvoiceRow>(`/invoices/${id}`),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['invoice', id] });
    void qc.invalidateQueries({ queryKey: ['fees-summary'] });
  };
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [refundFor, setRefundFor] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const record = useMutation({
    mutationFn: () =>
      api.post(`/invoices/${id}/payments`, {
        amountPaise: Math.round(Number(amount) * 100),
        method,
        reference: reference || undefined,
      }),
    onSuccess: () => {
      setAmount('');
      setReference('');
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api.post(`/invoices/${id}/cancel`, { reason: cancelReason }),
    onSuccess: refresh,
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const inv = q.data!;
  const open = inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID';

  return (
    <>
      <PageHeader
        title={`${inv.invoiceNo} · ${inv.title}`}
        description={`${inv.student?.user.profile?.firstName} ${inv.student?.user.profile?.lastName} (${inv.student?.studentCode}) · issued ${formatDate(inv.issueDate)} · due ${formatDate(inv.dueDate)}`}
        actions={
          inv.overdue ? <Badge color="red">overdue</Badge> : <StatusBadge status={inv.status} />
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Invoice">
          <table className="w-full text-sm">
            <tbody>
              {inv.lines?.map((l) => (
                <tr key={l.id}>
                  <td className="py-1">{l.description}</td>
                  <td className="py-1 text-right tabular-nums">{formatInr(l.amountPaise)}</td>
                </tr>
              ))}
              {inv.discountPaise > 0 && (
                <tr>
                  <td className="py-1">Discount</td>
                  <td className="py-1 text-right tabular-nums">− {formatInr(inv.discountPaise)}</td>
                </tr>
              )}
              {inv.taxPaise > 0 && (
                <tr>
                  <td className="py-1">Tax ({Number(inv.taxRatePercent)}%)</td>
                  <td className="py-1 text-right tabular-nums">{formatInr(inv.taxPaise)}</td>
                </tr>
              )}
              <tr className="border-t font-semibold">
                <td className="py-2">Total</td>
                <td className="py-2 text-right tabular-nums">{formatInr(inv.totalPaise)}</td>
              </tr>
              <tr>
                <td className="py-1">Paid</td>
                <td className="py-1 text-right tabular-nums">{formatInr(inv.paidPaise)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-1">Balance due</td>
                <td className="py-1 text-right tabular-nums">{formatInr(inv.balancePaise)}</td>
              </tr>
            </tbody>
          </table>
          {inv.cancelReason && <p className="muted mt-3 text-sm">Cancelled: {inv.cancelReason}</p>}
          {can(user, PERMISSIONS.FEES_MANAGE) && open && inv.paidPaise === 0 && (
            <div className="mt-4 flex items-end gap-2 border-t pt-4">
              <div className="flex-1">
                <Input
                  label="Cancel invoice — reason"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </div>
              <Button
                variant="danger"
                disabled={cancelReason.length < 3}
                loading={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Cancel invoice
              </Button>
            </div>
          )}
          {cancel.error && <ErrorState message={errorMessage(cancel.error)} />}
        </Card>
        <div className="space-y-6">
          {can(user, PERMISSIONS.PAYMENTS_RECORD) && open && (
            <Card title="Record a payment">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  record.mutate();
                }}
              >
                {record.error && <ErrorState message={errorMessage(record.error)} />}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Amount (₹)"
                    type="number"
                    min={0}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    hint={`Balance ${formatInr(inv.balancePaise)}`}
                  />
                  <Select
                    label="Method"
                    options={METHODS}
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                  />
                </div>
                <Input
                  label="Reference (UTR, cheque no., …)"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button type="submit" loading={record.isPending} disabled={!amount}>
                    Record payment
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setAmount(String(inv.balancePaise / 100))}
                  >
                    Full balance
                  </Button>
                </div>
              </form>
            </Card>
          )}
          <Card title="Payments">
            {!inv.payments?.length ? (
              <p className="muted text-sm">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {inv.payments.map((p) => (
                  <li key={p.id} className="py-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <Link
                          href={`/receipts/${p.id}`}
                          className="text-brand-600 font-mono text-xs hover:underline"
                        >
                          {p.receiptNo}
                        </Link>{' '}
                        · {formatDateTime(p.paidAt)} · {p.method.replace('_', ' ').toLowerCase()}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular-nums">{formatInr(p.amountPaise)}</span>
                        {p.status !== 'SUCCEEDED' && (
                          <Badge color="amber">{p.status.replace('_', ' ').toLowerCase()}</Badge>
                        )}
                        {can(user, PERMISSIONS.PAYMENTS_REFUND) &&
                          p.refundedPaise < p.amountPaise && (
                            <Button
                              variant="ghost"
                              onClick={() => setRefundFor(refundFor === p.id ? null : p.id)}
                            >
                              Refund
                            </Button>
                          )}
                      </span>
                    </div>
                    {p.refunds?.map((r) => (
                      <p key={r.id} className="muted ml-4 text-xs">
                        Refund {formatInr(r.amountPaise)} · {r.status.toLowerCase()} · {r.reason}
                      </p>
                    ))}
                    {refundFor === p.id && (
                      <RefundForm
                        p={p}
                        onDone={() => {
                          setRefundFor(null);
                          refresh();
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
