'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PERMISSIONS, ROLE_LABELS, type SystemRole } from '@cip/shared-types';
import { createStaffSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  Notice,
  PageHeader,
  Pagination,
  StatusBadge,
  Table,
} from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName, useList } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface StaffRow {
  id: string;
  employeeCode: string;
  jobTitle: string | null;
  user: {
    email: string | null;
    phone: string | null;
    status: string;
    profile: { firstName: string; lastName: string };
    roles: { role: { key: string; name: string } }[];
  };
}
interface Role {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
}

const NON_STAFF = ['student', 'parent', 'teacher', 'assistant_teacher'];

export default function StaffPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useList<StaffRow>('/staff');
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: () => api.get<Role[]>('/roles'),
    enabled: can(user, PERMISSIONS.ROLES_READ),
  });
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const f = useForm({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '' });
  return (
    <>
      <PageHeader
        title="Staff"
        actions={
          can(user, PERMISSIONS.STAFF_MANAGE) && (
            <Button onClick={() => setOpen(!open)}>{open ? 'Close' : 'Add staff member'}</Button>
          )
        }
      />
      {done && (
        <div className="mb-4">
          <Notice>Staff account created and invitation sent.</Notice>
        </div>
      )}
      {open && (
        <Card title="New staff account" className="mb-6">
          <form
            className="grid gap-4 sm:grid-cols-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const v = f.values;
              f.submit(
                createStaffSchema,
                {
                  firstName: v.firstName,
                  lastName: v.lastName,
                  email: blank(v.email),
                  phone: blank(v.phone),
                  jobTitle: blank(v.jobTitle),
                  roleIds,
                },
                async (d) => {
                  await api.post('/staff', d);
                  f.reset();
                  setRoleIds([]);
                  setOpen(false);
                  setDone(true);
                  qc.invalidateQueries({ queryKey: ['/staff'] });
                },
              );
            }}
          >
            {f.error && (
              <div className="sm:col-span-2">
                <ErrorState message={f.error} />
              </div>
            )}
            <Input label="First name" {...f.bind('firstName')} />
            <Input label="Last name" {...f.bind('lastName')} />
            <Input label="Email" type="email" {...f.bind('email')} />
            <Input label="Mobile" type="tel" {...f.bind('phone')} />
            <Input label="Job title" {...f.bind('jobTitle')} />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Roles</legend>
              <div className="flex flex-wrap gap-3 text-sm">
                {(roles.data ?? [])
                  .filter((r) => !NON_STAFF.includes(r.key))
                  .map((r) => (
                    <label key={r.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={roleIds.includes(r.id)}
                        onChange={(e) =>
                          setRoleIds(
                            e.target.checked
                              ? [...roleIds, r.id]
                              : roleIds.filter((x) => x !== r.id),
                          )
                        }
                      />
                      {r.name}
                    </label>
                  ))}
              </div>
              {f.errors.roleIds && <p className="text-xs text-red-600">Select at least one role</p>}
            </fieldset>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" loading={f.busy}>
                Create & invite
              </Button>
            </div>
          </form>
        </Card>
      )}
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState title="No staff accounts" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              { header: 'Name', cell: (r) => fullName(r.user.profile) },
              { header: 'Code', cell: (r) => r.employeeCode },
              { header: 'Title', cell: (r) => r.jobTitle ?? '—' },
              {
                header: 'Roles',
                cell: (r) =>
                  r.user.roles
                    .map((x) => ROLE_LABELS[x.role.key as SystemRole] ?? x.role.name)
                    .join(', '),
              },
              { header: 'Contact', cell: (r) => r.user.email ?? r.user.phone },
              { header: 'Account', cell: (r) => <StatusBadge status={r.user.status} /> },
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
