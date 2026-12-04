'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { createInvoiceSchema, invoicesFromPlanSchema } from '@cip/validation';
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
  Stat,
  StatusBadge,
  Table,
  Person,
  SearchField,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { StudentPicker } from '@/components/student-picker';
import { api, errorMessage, fieldErrors, formatDate, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/nav';
import { useList } from '@/lib/hooks';
import type { InvoiceRow } from '@/lib/types';

interface Summary {
  billedPaise: number;
  collectedPaise: number;
  refundedPaise: number;
  outstandingPaise: number;
  overduePaise: number;
  overdueCount: number;
  onlinePayments: boolean;
  byMethod: { method: string; amountPaise: number; count: number }[];
}

interface Plan {
  id: string;
  name: string;
  active: boolean;
  installments: { label: string; amountPaise: number }[];
}

const toPaise = (rupees: string) => Math.round(Number(rupees) * 100);

function NewInvoice({ onDone }: { onDone: (id?: string) => void }) {
  const [mode, setMode] = useState<'custom' | 'plan'>('plan');
  const [student, setStudent] = useState<{ id: string; label: string } | null>(null);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [lines, setLines] = useState([{ description: '', amount: '' }]);
  const [discount, setDiscount] = useState('');
  const [tax, setTax] = useState('0');
  const [planId, setPlanId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plans = useQuery({
    queryKey: ['fee-plans'],
    queryFn: () => api.get<Plan[]>('/fees/plans'),
  });

  async function submit() {
    setError(null);
    const body =
      mode === 'custom'
        ? {
            studentId: student?.id ?? '',
            title,
            dueDate,
            lines: lines
              .filter((l) => l.description || l.amount)
              .map((l) => ({ description: l.description, amountPaise: toPaise(l.amount) })),
            discountPaise: discount ? toPaise(discount) : 0,
            taxRatePercent: Number(tax) || 0,
          }
        : {
            studentId: student?.id ?? '',
            feePlanId: planId,
            startDate: startDate || undefined,
            discountPaise: discount ? toPaise(discount) : 0,
          };
    const schema = mode === 'custom' ? createInvoiceSchema : invoicesFromPlanSchema;
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await api.post<InvoiceRow | InvoiceRow[]>(
        mode === 'custom' ? '/invoices' : '/invoices/from-plan',
        parsed.data,
      );
      onDone(Array.isArray(res) ? undefined : res.id);
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="New invoice" className="mb-6">
      <div className="space-y-4">
        {error && <ErrorState message={error} />}
        <div className="flex gap-2">
          <Button
            variant={mode === 'plan' ? 'primary' : 'secondary'}
            onClick={() => setMode('plan')}
          >
            From fee plan
          </Button>
          <Button
            variant={mode === 'custom' ? 'primary' : 'secondary'}
            onClick={() => setMode('custom')}
          >
            Custom
          </Button>
        </div>
        <StudentPicker value={student} onChange={setStudent} error={errors.studentId} />
        {mode === 'plan' ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Select
              label="Fee plan"
              placeholder="Choose…"
              options={(plans.data ?? [])
                .filter((p) => p.active)
                .map((p) => ({
                  value: p.id,
                  label: `${p.name} (${formatInr(p.installments.reduce((s, i) => s + i.amountPaise, 0))})`,
                }))}
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              error={errors.feePlanId}
            />
            <Input
              label="First due date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              hint="Defaults to today"
            />
            <Input
              label="Discount on first instalment (₹)"
              type="number"
              min={0}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              error={errors.discountPaise}
            />
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                error={errors.title}
              />
              <Input
                label="Due date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                error={errors.dueDate}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Items</legend>
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_10rem] gap-2">
                  <input
                    aria-label={`Item ${i + 1} description`}
                    className="surface rounded-lg border px-3 py-2 text-sm"
                    placeholder="Description"
                    value={l.description}
                    onChange={(e) =>
                      setLines((ls) =>
                        ls.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)),
                      )
                    }
                  />
                  <input
                    aria-label={`Item ${i + 1} amount in rupees`}
                    className="surface rounded-lg border px-3 py-2 text-right text-sm"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="₹"
                    value={l.amount}
                    onChange={(e) =>
                      setLines((ls) =>
                        ls.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)),
                      )
                    }
                  />
                </div>
              ))}
              {errors.lines && <p className="text-xs text-red-600">{errors.lines}</p>}
              <Button
                variant="ghost"
                onClick={() => setLines((ls) => [...ls, { description: '', amount: '' }])}
              >
                + Add item
              </Button>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                label="Discount (₹)"
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                error={errors.discountPaise}
              />
              <Input
                label="Tax rate (%)"
                type="number"
                min={0}
                max={28}
                value={tax}
                onChange={(e) => setTax(e.target.value)}
                hint="e.g. 18 for GST, if your institute is registered"
              />
            </div>
          </>
        )}
        <Button loading={busy} onClick={submit}>
          {mode === 'plan' ? 'Generate invoices' : 'Issue invoice'}
        </Button>
      </div>
    </Card>
  );
}

export default function FeesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<{ status?: string; overdue?: string }>({});
  const summary = useQuery({
    queryKey: ['fees-summary'],
    queryFn: () => api.get<Summary>('/fees/summary'),
  });
  const list = useList<InvoiceRow>('/invoices', filter);
  const canManage = can(user, PERMISSIONS.FEES_MANAGE);

  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Fees & payments"
        description="Invoices, collections and dues. Amounts in INR."
        actions={
          <>
            <Link href="/fees/plans">
              <Button variant="secondary">
                <Icon name="layers" size={16} />
                Fee plans
              </Button>
            </Link>
            {canManage && (
              <Button onClick={() => setCreating((c) => !c)}>
                <Icon name={creating ? 'close' : 'plus'} size={16} />
                {creating ? 'Close' : 'New invoice'}
              </Button>
            )}
          </>
        }
      />
      {summary.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Collected (all time)"
            icon="wallet"
            tone="green"
            value={formatInr(summary.data.collectedPaise - summary.data.refundedPaise)}
            hint={
              summary.data.refundedPaise
                ? `after ${formatInr(summary.data.refundedPaise)} refunded`
                : 'net of refunds'
            }
          />
          <Stat
            label="Outstanding"
            icon="clock"
            tone="amber"
            value={formatInr(summary.data.outstandingPaise)}
            hint="issued, not yet paid"
          />
          <Stat
            label="Overdue"
            icon="alert"
            tone="red"
            value={formatInr(summary.data.overduePaise)}
            hint={`${summary.data.overdueCount} ${summary.data.overdueCount === 1 ? 'invoice' : 'invoices'} past due`}
          />
          <Stat
            label="Online payments"
            icon="lightning"
            tone={summary.data.onlinePayments ? 'violet' : 'slate'}
            value={summary.data.onlinePayments ? 'Enabled' : 'Off'}
            hint={
              summary.data.onlinePayments
                ? 'Students can pay in the portal'
                : 'Razorpay is not configured'
            }
          />
        </div>
      )}
      {creating && (
        <NewInvoice
          onDone={(id) => {
            setCreating(false);
            void qc.invalidateQueries({ queryKey: ['/invoices'] });
            void qc.invalidateQueries({ queryKey: ['fees-summary'] });
            if (id) router.push(`/fees/invoices/${id}`);
          }}
        />
      )}
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.total} {list.data.total === 1 ? 'invoice' : 'invoices'}
            </span>
          ) : null
        }
      >
        <SearchField
          label="Search invoices"
          className="w-full sm:w-72"
          placeholder="Invoice no., student name or code"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
        <div
          role="tablist"
          aria-label="Filter invoices"
          className="surface-2 border-theme flex flex-wrap rounded-lg border p-1 text-sm"
        >
          {[
            { value: '', label: 'All' },
            { value: 'overdue', label: 'Overdue' },
            { value: 'ISSUED', label: 'Unpaid' },
            { value: 'PARTIALLY_PAID', label: 'Part paid' },
            { value: 'PAID', label: 'Paid' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ].map((o) => {
            const current = filter.overdue ? 'overdue' : (filter.status ?? '');
            const on = current === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setFilter(
                    o.value === 'overdue'
                      ? { overdue: 'true' }
                      : o.value
                        ? { status: o.value }
                        : {},
                  );
                  list.setPage(1);
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition ${on ? 'surface shadow-card text-brand-700 dark:text-brand-200' : 'muted hover:text-[var(--text)]'}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState icon="wallet" title="No invoices match" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            rowHref={(r) => `/fees/invoices/${r.id}`}
            columns={[
              {
                header: 'Invoice',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block font-mono text-xs">{r.invoiceNo}</span>
                    <span className="muted block text-xs font-normal">{r.title}</span>
                  </span>
                ),
              },
              {
                header: 'Student',
                cell: (r) => (
                  <Person
                    size="sm"
                    name={
                      `${r.student?.user.profile?.firstName ?? ''} ${r.student?.user.profile?.lastName ?? ''}`.trim() ||
                      '—'
                    }
                    sub={r.student?.studentCode}
                  />
                ),
              },
              { header: 'Due', cell: (r) => formatDate(r.dueDate) },
              {
                header: 'Total',
                cell: (r) => <span className="tabular-nums">{formatInr(r.totalPaise)}</span>,
                className: 'text-right',
              },
              {
                header: 'Balance',
                cell: (r) => (
                  <span
                    className={`tabular-nums ${Number(r.balancePaise) > 0 ? 'font-semibold' : 'muted'}`}
                  >
                    {formatInr(r.balancePaise)}
                  </span>
                ),
                className: 'text-right',
              },
              {
                header: 'Status',
                cell: (r) =>
                  r.overdue ? <StatusBadge status="OVERDUE" /> : <StatusBadge status={r.status} />,
              },
            ]}
          />
          <Pagination
            page={list.page}
            pageSize={list.pageSize}
            total={list.data.total}
            onPage={list.setPage}
          />
        </>
      )}
    </>
  );
}
