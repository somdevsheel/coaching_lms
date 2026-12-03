'use client';

import { useQueryClient } from '@tanstack/react-query';
import { createSubjectSchema } from '@cip/validation';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  PageHeader,
  Pagination,
  Table,
} from '@/components/ui';
import { blank, useForm } from '@/components/form';
import { api, errorMessage } from '@/lib/api';
import { useList } from '@/lib/hooks';

interface SubjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  _count: { teachers: number; courses: number };
}

export default function SubjectsPage() {
  const qc = useQueryClient();
  const list = useList<SubjectRow>('/subjects');
  const f = useForm({ code: '', name: '', description: '' });
  return (
    <>
      <PageHeader title="Subjects" />
      <Card title="Add subject" className="mb-6">
        <form
          className="grid items-start gap-4 sm:grid-cols-[160px_1fr_2fr_auto]"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            f.submit(
              createSubjectSchema,
              {
                code: f.values.code,
                name: f.values.name,
                description: blank(f.values.description),
              },
              async (d) => {
                await api.post('/subjects', d);
                f.reset();
                qc.invalidateQueries({ queryKey: ['/subjects'] });
              },
            );
          }}
        >
          <Input label="Code" placeholder="PHY" {...f.bind('code')} />
          <Input label="Name" placeholder="Physics" {...f.bind('name')} />
          <Input label="Description" {...f.bind('description')} />
          <Button type="submit" className="sm:mt-7" loading={f.busy}>
            Add
          </Button>
          {f.error && (
            <div className="sm:col-span-4">
              <ErrorState message={f.error} />
            </div>
          )}
        </form>
      </Card>
      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} />
      ) : !list.data?.items.length ? (
        <EmptyState title="No subjects yet" />
      ) : (
        <>
          <Table
            rows={list.data.items}
            rowKey={(r) => r.id}
            columns={[
              { header: 'Code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { header: 'Name', cell: (r) => r.name },
              { header: 'Courses', cell: (r) => r._count.courses },
              { header: 'Teachers', cell: (r) => r._count.teachers },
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
