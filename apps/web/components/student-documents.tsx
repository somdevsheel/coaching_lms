'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage, formatDate } from '@/lib/api';
import { formatBytes, type SignedUrl } from '@/lib/types';
import { Badge, Button, Card, ErrorState, Select } from './ui';
import { openSigned, UploadButton } from './upload';

interface StudentDocument {
  id: string;
  type: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  verifiedAt: string | null;
  createdAt: string;
}

const TYPES = ['ID_PROOF', 'ADDRESS_PROOF', 'PHOTO', 'MARKSHEET', 'CERTIFICATE', 'OTHER'];
const label = (t: string) => t.replace(/_/g, ' ').toLowerCase();

/** Admission documents. Viewing a document is audited. */
export function StudentDocuments({
  studentId,
  canManage,
}: {
  studentId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const key = ['student-documents', studentId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<StudentDocument[]>(`/students/${studentId}/documents`),
  });
  const [type, setType] = useState('ID_PROOF');
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: key });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Card title="Documents" className="lg:col-span-3">
      {error && <ErrorState message={error} />}
      {q.error ? (
        <ErrorState message={errorMessage(q.error)} />
      ) : (
        <ul className="divide-theme mb-4 divide-y text-sm">
          {q.data?.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium capitalize">{label(d.type)}</span> · {d.fileName}
                <span className="muted">
                  {' '}
                  · {formatBytes(d.sizeBytes)} · {formatDate(d.createdAt)}
                </span>
              </span>
              {d.verifiedAt ? (
                <Badge color="green">verified</Badge>
              ) : (
                <Badge color="amber">not verified</Badge>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  openSigned(() =>
                    api.post<SignedUrl>(`/students/${studentId}/documents/${d.id}/url`),
                  )
                }
              >
                View
              </Button>
              {canManage && (
                <>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      act(() =>
                        api.patch(`/students/${studentId}/documents/${d.id}`, {
                          verified: !d.verifiedAt,
                        }),
                      )
                    }
                  >
                    {d.verifiedAt ? 'Unverify' : 'Verify'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      confirm(`Delete ${d.fileName}?`) &&
                      act(() => api.delete(`/students/${studentId}/documents/${d.id}`))
                    }
                  >
                    Delete
                  </Button>
                </>
              )}
            </li>
          ))}
          {q.data && !q.data.length && <li className="muted py-2">No documents uploaded.</li>}
        </ul>
      )}
      {canManage && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Select
              label="Document type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              options={TYPES.map((t) => ({ value: t, label: label(t) }))}
            />
          </div>
          <UploadButton
            path={`/students/${studentId}/documents`}
            accept="application/pdf,image/png,image/jpeg,image/webp"
            label="Upload document"
            fields={{ type }}
            onUploaded={() => qc.invalidateQueries({ queryKey: key })}
          />
        </div>
      )}
    </Card>
  );
}
