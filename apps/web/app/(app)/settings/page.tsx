'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { PERMISSIONS } from '@cip/shared-types';
import { academicSessionSchema, createClassroomSchema, z } from '@cip/validation';
import { Badge, Button, Card, ErrorState, Input, Loading, PageHeader } from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { api, formatDate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/nav';

interface Profile {
  name: string;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  gstin?: string | null;
}

const profileSchema = z.object({
  name: z.string().trim().min(2),
  email: z.email().optional(),
  phone: z.string().optional(),
  website: z.url().optional(),
  address: z.string().optional(),
  gstin: z.string().optional(),
});

function ProfileCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['institute-profile'],
    queryFn: () => api.get<Profile | null>('/institute/profile'),
  });
  const f = useForm({ name: '', email: '', phone: '', website: '', address: '', gstin: '' });
  useEffect(() => {
    if (q.data) {
      f.set('name', q.data.name ?? '');
      f.set('email', q.data.email ?? '');
      f.set('phone', q.data.phone ?? '');
      f.set('website', q.data.website ?? '');
      f.set('address', q.data.address ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  const v = f.values;
  return (
    <Card title="Institute profile">
      <form
        className="grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          f.submit(
            profileSchema,
            {
              name: v.name,
              email: blank(v.email),
              phone: blank(v.phone),
              website: blank(v.website),
              address: blank(v.address),
              gstin: blank(v.gstin),
            },
            async (d) => {
              await api.patch('/institute/profile', d);
              qc.invalidateQueries({ queryKey: ['institute-profile'] });
            },
          );
        }}
      >
        {f.error && (
          <div className="sm:col-span-2">
            <ErrorState message={f.error} />
          </div>
        )}
        <Input label="Institute name" {...f.bind('name')} />
        <Input label="Email" {...f.bind('email')} />
        <Input label="Phone" {...f.bind('phone')} />
        <Input label="Website" {...f.bind('website')} />
        <Input label="GSTIN" hint="Leave blank to keep the current value" {...f.bind('gstin')} />
        <Input label="Address" {...f.bind('address')} />
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" loading={f.busy}>
            Save
          </Button>
        </div>
      </form>
    </Card>
  );
}

function ClassroomsCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['options', '/classrooms', {}],
    queryFn: () =>
      api.get<
        {
          id: string;
          name: string;
          capacity: number | null;
          location: string | null;
          isActive: boolean;
        }[]
      >('/classrooms'),
  });
  const f = useForm({ name: '', capacity: '', location: '' });
  return (
    <Card title="Classrooms">
      {q.isLoading ? (
        <Loading />
      ) : (
        <ul className="mb-4 space-y-1 text-sm">
          {q.data?.map((c) => (
            <li key={c.id}>
              {c.name} {c.capacity ? <span className="muted">· {c.capacity} seats</span> : null}{' '}
              {c.location ? <span className="muted">· {c.location}</span> : null}{' '}
              {!c.isActive && <Badge>inactive</Badge>}
            </li>
          ))}
          {!q.data?.length && <li className="muted">No classrooms yet.</li>}
        </ul>
      )}
      <form
        className="grid gap-3 sm:grid-cols-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          f.submit(
            createClassroomSchema,
            {
              name: f.values.name,
              capacity: f.values.capacity ? Number(f.values.capacity) : undefined,
              location: blank(f.values.location),
            },
            async (d) => {
              await api.post('/classrooms', d);
              f.reset();
              qc.invalidateQueries({ queryKey: ['options', '/classrooms'] });
            },
          );
        }}
      >
        <Input label="Name" {...f.bind('name')} />
        <Input label="Capacity" type="number" min={1} {...f.bind('capacity')} />
        <Input label="Location" {...f.bind('location')} />
        {f.error && (
          <div className="sm:col-span-3">
            <ErrorState message={f.error} />
          </div>
        )}
        <div className="sm:col-span-3">
          <Button type="submit" variant="secondary" loading={f.busy}>
            Add classroom
          </Button>
        </div>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['academic-sessions'],
    queryFn: () =>
      api.get<
        { id: string; name: string; startDate: string; endDate: string; isCurrent: boolean }[]
      >('/academic-sessions'),
  });
  const f = useForm({ name: '', startDate: '', endDate: '' });
  const setCurrent = useMutation({
    mutationFn: (id: string) => api.post(`/academic-sessions/${id}/set-current`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['academic-sessions'] }),
  });
  return (
    <Card title="Academic sessions">
      <ul className="mb-4 space-y-1 text-sm">
        {q.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between">
            <span>
              {s.name}{' '}
              <span className="muted">
                ({formatDate(s.startDate)} – {formatDate(s.endDate)})
              </span>
            </span>
            {s.isCurrent ? (
              <Badge color="green">current</Badge>
            ) : (
              <Button variant="ghost" onClick={() => setCurrent.mutate(s.id)}>
                Make current
              </Button>
            )}
          </li>
        ))}
        {!q.data?.length && <li className="muted">No sessions yet.</li>}
      </ul>
      <form
        className="grid gap-3 sm:grid-cols-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          f.submit(
            academicSessionSchema,
            { ...f.values, isCurrent: !q.data?.length },
            async (d) => {
              await api.post('/academic-sessions', d);
              f.reset();
              qc.invalidateQueries({ queryKey: ['academic-sessions'] });
            },
          );
        }}
      >
        <Input label="Name" placeholder="2026–27" {...f.bind('name')} />
        <Input label="Start" type="date" {...f.bind('startDate')} />
        <Input label="End" type="date" {...f.bind('endDate')} />
        {f.error && (
          <div className="sm:col-span-3">
            <ErrorState message={f.error} />
          </div>
        )}
        <div className="sm:col-span-3">
          <Button type="submit" variant="secondary" loading={f.busy}>
            Add session
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="Institute settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        {can(user, PERMISSIONS.SETTINGS_MANAGE) && (
          <div className="lg:col-span-2">
            <ProfileCard />
          </div>
        )}
        {can(user, PERMISSIONS.CLASSROOMS_MANAGE) && <ClassroomsCard />}
        {can(user, PERMISSIONS.ACADEMIC_SESSIONS_MANAGE) && <SessionsCard />}
      </div>
    </>
  );
}
