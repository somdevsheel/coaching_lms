'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { createTeacherSchema } from '@cip/validation';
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
  Person,
  SearchField,
  StatusBadge,
  Table,
  Toolbar,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { blank, useForm } from '@/components/form';
import { useOptions } from '@/components/options';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fullName, useList } from '@/lib/hooks';
import { can } from '@/lib/nav';

interface TeacherRow {
  id: string;
  employeeCode: string;
  employmentStatus: string;
  experienceYears: number | null;
  user: {
    email: string | null;
    phone: string | null;
    status: string;
    profile: { firstName: string; lastName: string };
  };
  subjects: { subject: { name: string } }[];
  _count: { batches: number };
}

function CreateTeacher({ onDone }: { onDone: () => void }) {
  const f = useForm({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    experienceYears: '',
    bio: '',
  });
  const subjects = useOptions('/subjects');
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [assistant, setAssistant] = useState(false);
  return (
    <Card title="Add teacher">
      <form
        className="grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const v = f.values;
          f.submit(
            createTeacherSchema,
            {
              firstName: v.firstName,
              lastName: v.lastName,
              email: blank(v.email),
              phone: blank(v.phone),
              experienceYears: v.experienceYears ? Number(v.experienceYears) : undefined,
              bio: blank(v.bio),
              subjectIds,
              assistant,
            },
            async (data) => {
              await api.post('/teachers', data);
              f.reset();
              setSubjectIds([]);
              onDone();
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
        <Input label="Experience (years)" type="number" min={0} {...f.bind('experienceYears')} />
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Subjects</legend>
          <div className="flex flex-wrap gap-2">
            {(subjects.data ?? []).map((s) => (
              <label key={s.value} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={subjectIds.includes(s.value)}
                  onChange={(e) =>
                    setSubjectIds(
                      e.target.checked
                        ? [...subjectIds, s.value]
                        : subjectIds.filter((x) => x !== s.value),
                    )
                  }
                />
                {s.label}
              </label>
            ))}
            {!subjects.data?.length && <span className="muted text-sm">No subjects yet.</span>}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={assistant}
            onChange={(e) => setAssistant(e.target.checked)}
          />{' '}
          Assistant teacher
        </label>
        <div className="flex items-end justify-end sm:col-span-2">
          <Button type="submit" loading={f.busy}>
            Create & send invite
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function TeachersPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useList<TeacherRow>('/teachers');
  const [showForm, setShowForm] = useState(false);
  const [created, setCreated] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Teachers"
        description="Faculty, the subjects they teach and their batches."
        actions={
          can(user, PERMISSIONS.TEACHERS_CREATE) && (
            <Button onClick={() => setShowForm(!showForm)}>
              <Icon name={showForm ? 'close' : 'plus'} size={16} />
              {showForm ? 'Close' : 'Add teacher'}
            </Button>
          )
        }
      />
      {created && (
        <div className="mb-4">
          <Notice>Teacher created. They have been emailed an invitation to set a password.</Notice>
        </div>
      )}
      {showForm && (
        <div className="mb-6">
          <CreateTeacher
            onDone={() => {
              setShowForm(false);
              setCreated(true);
              qc.invalidateQueries({ queryKey: ['/teachers'] });
            }}
          />
        </div>
      )}
      <Toolbar
        end={
          list.data ? (
            <span className="muted text-sm">
              {list.data.total} {list.data.total === 1 ? 'teacher' : 'teachers'}
            </span>
          ) : null
        }
      >
        <SearchField
          label="Search teachers"
          className="w-full sm:w-80"
          placeholder="Search name, employee code or email"
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
        />
      </Toolbar>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.items.length ? (
        <EmptyState icon="presentation" title="No teachers found" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              {
                header: 'Teacher',
                cell: (r) => (
                  <Person
                    name={fullName(r.user.profile)}
                    sub={`${r.employeeCode}${r.experienceYears != null ? ` · ${r.experienceYears} yrs exp.` : ''}`}
                  />
                ),
              },
              {
                header: 'Contact',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block">{r.user.email ?? '—'}</span>
                    {r.user.phone && <span className="muted block text-xs">{r.user.phone}</span>}
                  </span>
                ),
              },
              {
                header: 'Subjects',
                cell: (r) =>
                  r.subjects.length ? (
                    <span className="flex flex-wrap gap-1">
                      {r.subjects.map((x) => (
                        <span
                          key={x.subject.name}
                          className="surface-2 border-theme rounded-md border px-1.5 py-0.5 text-xs"
                        >
                          {x.subject.name}
                        </span>
                      ))}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              { header: 'Batches', cell: (r) => r._count.batches },
              {
                header: 'Status',
                cell: (r) => (
                  <StatusBadge
                    status={r.user.status === 'ACTIVE' ? r.employmentStatus : r.user.status}
                  />
                ),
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
