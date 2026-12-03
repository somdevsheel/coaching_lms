'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, ErrorState, Notice, PageHeader, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

interface ImportResult {
  valid: boolean;
  created: number;
  rows?: number;
  errors: { row: number; message: string }[];
}

const TEMPLATE =
  'firstName,lastName,email,phone,dateOfBirth,gender,guardianName,guardianRelation,guardianPhone,courseCode,batchCode,status';

export default function ImportStudentsPage() {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'dry' | 'commit' | null>(null);

  async function run(dryRun: boolean) {
    setBusy(dryRun ? 'dry' : 'commit');
    setError(null);
    try {
      setResult(await api.post<ImportResult>('/students/import', { csv, dryRun }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) return setError('File is larger than 2 MB');
    setCsv(await file.text());
    setResult(null);
  }

  return (
    <>
      <PageHeader
        title="Import students"
        description="Validate first, then import. Nothing is saved if any row is invalid."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="CSV data" className="lg:col-span-2">
          <div className="space-y-4">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => onFile(e.target.files?.[0])}
              aria-label="Choose CSV file"
              className="text-sm"
            />
            <Textarea
              label="Or paste CSV"
              rows={10}
              className="font-mono text-xs"
              value={csv}
              onChange={(e) => {
                setCsv(e.target.value);
                setResult(null);
              }}
            />
            {error && <ErrorState message={error} />}
            <div className="flex gap-3">
              <Button
                variant="secondary"
                disabled={!csv.trim()}
                loading={busy === 'dry'}
                onClick={() => run(true)}
              >
                Validate
              </Button>
              <Button
                disabled={!result?.valid || result.created > 0}
                loading={busy === 'commit'}
                onClick={() => run(false)}
              >
                Import {result?.rows ? `${result.rows} students` : ''}
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Format">
          <p className="muted mb-2 text-sm">
            Header row (only firstName and lastName are required; each row needs an email or phone):
          </p>
          <code className="block break-all rounded bg-black/5 p-2 text-xs dark:bg-white/5">
            {TEMPLATE}
          </code>
          <p className="muted mt-3 text-sm">
            Status defaults to ADMITTED. Students with a batch code are placed in that batch
            (capacity enforced). Each student receives an invitation.
          </p>
        </Card>
      </div>
      {result && (
        <div className="mt-6 space-y-3">
          {result.created > 0 ? (
            <Notice>
              Imported {result.created} students.{' '}
              <Link className="underline" href="/students">
                View students
              </Link>
            </Notice>
          ) : result.valid ? (
            <Notice tone="info">{result.rows} rows are valid and ready to import.</Notice>
          ) : (
            <Card title={`${result.errors.length} problems found`}>
              <ul className="space-y-1 text-sm text-red-700 dark:text-red-300">
                {result.errors.map((e, i) => (
                  <li key={i}>
                    {e.row > 0 ? `Row ${e.row}: ` : ''}
                    {e.message}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
