'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Card, ErrorState, Loading, PageHeader } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: { permission: { key: string } }[];
  _count: { users: number };
}

export default function RolesPage() {
  const q = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="System roles are maintained by the platform. Teachers and students access their own batches and records through assignment, not through these permissions."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data!.map((r) => (
          <Card
            key={r.id}
            title={
              <span className="flex items-center gap-2">
                {r.name} {r.isSystem ? <Badge>system</Badge> : <Badge color="blue">custom</Badge>}
              </span>
            }
            actions={<span className="muted text-sm">{r._count.users} users</span>}
          >
            {r.permissions.length ? (
              <div className="flex flex-wrap gap-1.5">
                {r.permissions.map((p) => (
                  <code
                    key={p.permission.key}
                    className="rounded bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10"
                  >
                    {p.permission.key}
                  </code>
                ))}
              </div>
            ) : (
              <p className="muted text-sm">No administrative permissions.</p>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
