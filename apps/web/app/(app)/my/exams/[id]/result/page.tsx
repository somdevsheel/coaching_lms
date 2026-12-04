'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Icon } from '@/components/icons';
import { BackLink, Badge, Card, ErrorState, Loading, ScoreRing, Stat } from '@/components/ui';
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

type Q = Result['questions'][number];

function given(q: Q) {
  const r = q.response;
  if (!r) return null;
  if (r.optionIds?.length) return r.optionIds.join(', ');
  if (typeof r.value === 'number') return String(r.value);
  return r.text || null;
}

function key(q: Q) {
  if (q.type === 'SHORT_TEXT') return 'Marked by your teacher';
  if (q.type === 'NUMERIC') return String((q.answerKey as { value: number }).value);
  return (q.answerKey as string[]).join(', ');
}

const outcome = (q: Q) =>
  !given(q)
    ? 'skipped'
    : q.awardedMarks >= q.marks
      ? 'correct'
      : q.awardedMarks > 0
        ? 'partial'
        : 'wrong';

function Option({ id, text, q }: { id: string; text: string; q: Q }) {
  const correct = Array.isArray(q.answerKey) && (q.answerKey as string[]).includes(id);
  const chosen = q.response?.optionIds?.includes(id) ?? false;
  const cls = correct
    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200'
    : chosen
      ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-500/10 dark:text-red-200'
      : 'border-theme';
  return (
    <li className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${cls}`}>
      <span className="surface-2 border-theme flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold uppercase">
        {id}
      </span>
      <span className="flex-1">{text}</span>
      {chosen && <span className="text-xs font-medium">Your answer</span>}
      {correct && <Icon name="check" size={16} />}
    </li>
  );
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
  const pct = r.score !== null && r.exam.maxMarks ? (r.score / r.exam.maxMarks) * 100 : 0;
  const percentile =
    r.rank && r.outOf > 1 ? Math.round(((r.outOf - r.rank) / (r.outOf - 1)) * 100) : null;
  const counts = r.questions.reduce(
    (acc, x) => ({ ...acc, [outcome(x)]: (acc[outcome(x)] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <>
      <BackLink href="/my/exams">All exams</BackLink>
      <section className="surface shadow-card mb-6 overflow-hidden rounded-2xl border">
        <div className="flex flex-col items-center gap-6 p-6 sm:flex-row sm:p-8">
          <ScoreRing value={pct} label={`Scored ${Math.round(pct)} percent`} size={132}>
            {r.score === null ? (
              <span className="muted text-sm font-medium">Absent</span>
            ) : (
              <>
                <span className="text-3xl font-bold tabular-nums">{r.score}</span>
                <span className="muted text-xs">of {r.exam.maxMarks}</span>
              </>
            )}
          </ScoreRing>
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-400">
              Result
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{r.exam.title}</h1>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              {r.passed !== null && (
                <Badge color={r.passed ? 'green' : 'red'}>
                  {r.passed ? 'Passed' : 'Below pass mark'}
                </Badge>
              )}
              {r.score !== null && <Badge color="blue">{Math.round(pct)}%</Badge>}
              {r.exam.passMarks != null && (
                <span className="muted text-xs">Pass mark {r.exam.passMarks}</span>
              )}
            </div>
            {r.remarks && (
              <p className="surface-2 border-theme mt-4 rounded-lg border px-3 py-2 text-sm">
                <span className="font-medium">Teacher&apos;s remarks: </span>
                {r.remarks}
              </p>
            )}
          </div>
        </div>
      </section>
      <div
        className={`mb-6 grid gap-4 sm:grid-cols-2 ${r.questions.length ? 'lg:grid-cols-4' : ''}`}
      >
        <Stat
          label="Rank"
          icon="trophy"
          tone="amber"
          value={r.rank ? `#${r.rank}` : '—'}
          hint={r.rank ? `out of ${r.outOf} students` : undefined}
        />
        <Stat
          label="Percentile"
          icon="trendingUp"
          tone="violet"
          value={percentile !== null ? `${percentile}th` : '—'}
          hint={percentile !== null ? `ahead of ${percentile}% of the batch` : undefined}
        />
        {r.questions.length > 0 && (
          <>
            <Stat
              label="Correct"
              icon="checkCircle"
              tone="green"
              value={r.questions.length ? (counts.correct ?? 0) : '—'}
              hint={
                r.questions.length
                  ? `${counts.partial ? `${counts.partial} partly · ` : ''}of ${r.questions.length} questions`
                  : 'offline exam'
              }
            />
            <Stat
              label="Wrong / skipped"
              icon="xCircle"
              tone="red"
              value={r.questions.length ? `${counts.wrong ?? 0} / ${counts.skipped ?? 0}` : '—'}
            />
          </>
        )}
      </div>
      {r.questions.length > 0 && (
        <Card
          title="Answer review"
          icon="clipboard"
          description="Correct options are highlighted in green."
        >
          <ol className="space-y-6">
            {r.questions.map((x, i) => {
              const o = outcome(x);
              return (
                <li
                  key={x.id}
                  className="border-theme border-b pb-6 text-sm last:border-0 last:pb-0"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium leading-relaxed">
                      <span className="muted mr-1">Q{i + 1}.</span>
                      {x.text}
                    </p>
                    <Badge
                      color={
                        o === 'correct'
                          ? 'green'
                          : o === 'partial'
                            ? 'amber'
                            : o === 'wrong'
                              ? 'red'
                              : 'gray'
                      }
                    >
                      {x.awardedMarks > 0 ? '+' : ''}
                      {x.awardedMarks}/{x.marks}
                    </Badge>
                  </div>
                  {x.options ? (
                    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                      {x.options.map((op) => (
                        <Option key={op.id} id={op.id} text={op.text} q={x} />
                      ))}
                    </ul>
                  ) : (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <p className="surface-2 border-theme rounded-lg border px-3 py-2">
                        <span className="muted block text-xs">Your answer</span>
                        {given(x) ?? 'Not answered'}
                      </p>
                      <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200">
                        <span className="block text-xs opacity-80">Correct answer</span>
                        {key(x)}
                      </p>
                    </div>
                  )}
                  {!given(x) && x.options && (
                    <p className="muted mt-2 text-xs">You skipped this question.</p>
                  )}
                  {x.explanation && (
                    <p className="mt-3 flex gap-2 rounded-lg bg-brand-50 px-3 py-2 text-brand-900 dark:bg-brand-500/10 dark:text-brand-100">
                      <Icon name="sparkles" size={16} className="mt-0.5 shrink-0" />
                      <span>{x.explanation}</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      )}
    </>
  );
}
