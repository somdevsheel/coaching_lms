'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Badge, Card, ErrorState, Loading, PageHeader, Stat } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

interface Result {
  exam: { title: string; mode: string; maxMarks: number; passMarks: number | null };
  score: number | null;
  remarks: string | null;
  rank: number | null;
  outOf: number;
  passed: boolean | null;
  questions: {
    id: string;
    type: string;
    text: string;
    options: { id: string; text: string }[] | null;
    marks: number;
    answerKey: unknown;
    explanation: string | null;
    response: { optionIds?: string[]; value?: number; text?: string } | null;
    awardedMarks: number;
  }[];
}

function given(q: Result['questions'][number]) {
  const r = q.response;
  if (!r) return '—';
  if (r.optionIds?.length) return r.optionIds.join(', ');
  if (typeof r.value === 'number') return String(r.value);
  return r.text || '—';
}

function key(q: Result['questions'][number]) {
  if (q.type === 'SHORT_TEXT') return 'marked by teacher';
  if (q.type === 'NUMERIC') return String((q.answerKey as { value: number }).value);
  return (q.answerKey as string[]).join(', ');
}

export default function ExamResultPage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ['result', id],
    queryFn: () => api.get<Result>(`/exams/${id}/my-result`),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState message={errorMessage(q.error)} />;
  const r = q.data!;
  return (
    <>
      <PageHeader title={r.exam.title} description="Result" />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Score" value={r.score === null ? 'Absent' : `${r.score}/${r.exam.maxMarks}`} />
        <Stat label="Rank" value={r.rank ? `${r.rank} of ${r.outOf}` : '—'} />
        <Stat
          label="Result"
          value={r.passed === null ? '—' : r.passed ? 'Pass' : 'Below pass mark'}
        />
        <Stat label="Remarks" value={r.remarks ?? '—'} />
      </div>
      {r.questions.length > 0 && (
        <Card title="Answer review">
          <ol className="space-y-4">
            {r.questions.map((x, i) => (
              <li key={x.id} className="text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">
                    {i + 1}. {x.text}
                  </p>
                  <Badge color={x.awardedMarks > 0 ? 'green' : x.awardedMarks < 0 ? 'red' : 'gray'}>
                    {x.awardedMarks > 0 ? '+' : ''}
                    {x.awardedMarks}/{x.marks}
                  </Badge>
                </div>
                {x.options && (
                  <ul className="muted ml-4">
                    {x.options.map((o) => (
                      <li key={o.id}>
                        {o.id}) {o.text}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1">
                  Your answer: <strong>{given(x)}</strong> · Correct: <strong>{key(x)}</strong>
                </p>
                {x.explanation && <p className="muted mt-1">{x.explanation}</p>}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}
