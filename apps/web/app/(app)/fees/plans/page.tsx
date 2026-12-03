'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { feePlanSchema } from '@cip/validation';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Select,
} from '@/components/ui';
import { useOptions } from '@/components/options';
import { api, errorMessage, fieldErrors, formatInr } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/nav';

interface Plan {
  id: string;
  name: string;
  active: boolean;
  taxRatePercent: string;
  course: { code: string; title: string } | null;
  installments: { id: string; label: string; amountPaise: number; dueAfterDays: number }[];
}

export default function FeePlansPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const plans = useQuery({
    queryKey: ['fee-plans'],
    queryFn: () => api.get<Plan[]>('/fees/plans'),
  });
  const courses = useOptions('/courses');
  const [name, setName] = useState('');
  const [courseId, setCourseId] = useState('');
  const [tax, setTax] = useState('0');
  const [rows, setRows] = useState([{ label: 'Admission fee', amount: '', days: '0' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (p: Plan) => api.patch(`/fees/plans/${p.id}`, { active: !p.active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fee-plans'] }),
  });
  const create = useMutation({
    mutationFn: (body: unknown) => api.post('/fees/plans', body),
    onSuccess: () => {
      setName('');
      setRows([{ label: 'Admission fee', amount: '', days: '0' }]);
      void qc.invalidateQueries({ queryKey: ['fee-plans'] });
    },
    onError: (e) => {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    },
  });
  const manage = can(user, PERMISSIONS.FEES_MANAGE);

  function submit() {
    setError(null);
    const body = {
      name,
      courseId: courseId || undefined,
      taxRatePercent: Number(tax) || 0,
      installments: rows.map((r) => ({
        label: r.label,
        amountPaise: Math.round(Number(r.amount) * 100),
        dueAfterDays: Number(r.days) || 0,
      })),
    };
    const parsed = feePlanSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader
        title="Fee plans"
        description="Reusable instalment schedules used to generate invoices."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Plans">
          {plans.isLoading ? (
            <Loading />
          ) : plans.error ? (
            <ErrorState message={errorMessage(plans.error)} />
          ) : !plans.data?.length ? (
            <EmptyState title="No fee plans yet" />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {plans.data.map((p) => (
                <li key={p.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">
                      {p.name} {p.course && <span className="muted">· {p.course.code}</span>}
                    </p>
                    <span className="flex items-center gap-2">
                      {!p.active && <Badge>inactive</Badge>}
                      {manage && (
                        <Button variant="ghost" onClick={() => toggle.mutate(p)}>
                          {p.active ? 'Deactivate' : 'Activate'}
                        </Button>
                      )}
                    </span>
                  </div>
                  <ul className="muted mt-1">
                    {p.installments.map((i) => (
                      <li key={i.id}>
                        {i.label}: {formatInr(i.amountPaise)} · due after {i.dueAfterDays} days
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs">
                    Total {formatInr(p.installments.reduce((s, i) => s + i.amountPaise, 0))}
                    {Number(p.taxRatePercent) ? ` + ${Number(p.taxRatePercent)}% tax` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {manage && (
          <Card title="New fee plan">
            <div className="space-y-3">
              {error && <ErrorState message={error} />}
              <Input
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={errors.name}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Course (optional)"
                  placeholder="—"
                  options={courses.data ?? []}
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                />
                <Input
                  label="Tax rate (%)"
                  type="number"
                  min={0}
                  max={28}
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Instalments</legend>
                {rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-[1fr_8rem_6rem] gap-2">
                    <input
                      aria-label={`Instalment ${i + 1} label`}
                      className="surface rounded-lg border px-3 py-2 text-sm"
                      value={r.label}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)),
                        )
                      }
                    />
                    <input
                      aria-label={`Instalment ${i + 1} amount in rupees`}
                      type="number"
                      min={0}
                      placeholder="₹"
                      className="surface rounded-lg border px-3 py-2 text-right text-sm"
                      value={r.amount}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)),
                        )
                      }
                    />
                    <input
                      aria-label={`Instalment ${i + 1} due after days`}
                      type="number"
                      min={0}
                      placeholder="days"
                      className="surface rounded-lg border px-3 py-2 text-right text-sm"
                      value={r.days}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((y, j) => (j === i ? { ...y, days: e.target.value } : y)),
                        )
                      }
                    />
                  </div>
                ))}
                {Object.entries(errors)
                  .filter(([k]) => k.startsWith('installments'))
                  .slice(0, 1)
                  .map(([k, v]) => (
                    <p key={k} className="text-xs text-red-600">
                      {v}
                    </p>
                  ))}
                <Button
                  variant="ghost"
                  onClick={() =>
                    setRows((x) => [
                      ...x,
                      {
                        label: `Instalment ${x.length + 1}`,
                        amount: '',
                        days: String(x.length * 30),
                      },
                    ])
                  }
                >
                  + Add instalment
                </Button>
              </fieldset>
              <Button loading={create.isPending} onClick={submit}>
                Save plan
              </Button>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
