'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { examQuestionSchema } from '@cip/validation';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  Notice,
  PageHeader,
  Select,
  Stat,
  StatusBadge,
  Textarea,
  Person,
  ProgressBar,
  BackLink,
} from '@/components/ui';
import { api, errorMessage, fieldErrors, formatDateTime } from '@/lib/api';
import type { ExamRow } from '@/lib/types';

interface Question {
  id: string;
  position: number;
  type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'NUMERIC' | 'SHORT_TEXT';
  text: string;
  options: { id: string; text: string }[] | null;
  answerKey: unknown;
  marks: string | number;
  negativeMarks: string | number;
}

function RankBadge({ rank }: { rank: number | null }) {
  const medal =
    rank === 1
      ? 'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-500/20 dark:text-amber-200'
      : rank === 2
        ? 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-500/20 dark:text-slate-200'
        : rank === 3
          ? 'bg-orange-100 text-orange-800 ring-orange-300 dark:bg-orange-500/20 dark:text-orange-200'
          : 'muted ring-transparent';
  return (
    <span
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ring-1 ${medal}`}
      aria-label={rank ? `Rank ${rank}` : 'Unranked'}
    >
      {rank ?? '–'}
    </span>
  );
}

interface Results {
  exam: ExamRow;
  stats: {
    attempted: number;
    pendingManualGrading: number;
    average: number | null;
    highest: number | null;
  };
  rows: {
    studentId: string;
    studentCode: string;
    firstName: string;
    lastName: string;
    attemptId: string | null;
    status: string | null;
    score: number | null;
    remarks: string | null;
    rank: number | null;
  }[];
}

const TYPE_LABEL: Record<Question['type'], string> = {
  SINGLE_CHOICE: 'Single choice',
  MULTIPLE_CHOICE: 'Multiple choice',
  NUMERIC: 'Numeric',
  SHORT_TEXT: 'Short answer (hand-marked)',
};
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];

function AnswerKey({ q }: { q: Question }) {
  if (q.type === 'SHORT_TEXT') return <span className="muted">marked by hand</span>;
  if (q.type === 'NUMERIC') {
    const k = q.answerKey as { value: number; tolerance: number };
    return (
      <span>
        {k.value}
        {k.tolerance ? ` ± ${k.tolerance}` : ''}
      </span>
    );
  }
  return <span>{(q.answerKey as string[]).join(', ')}</span>;
}

function QuestionForm({ examId, onDone }: { examId: string; onDone: () => void }) {
  const [type, setType] = useState<Question['type']>('SINGLE_CHOICE');
  const [text, setText] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState<string[]>([]);
  const [numeric, setNumeric] = useState('');
  const [tolerance, setTolerance] = useState('0');
  const [marks, setMarks] = useState('4');
  const [negative, setNegative] = useState('0');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const choice = type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE';

  const save = useMutation({
    mutationFn: (body: unknown) => api.post(`/exams/${examId}/questions`, body),
    onSuccess: () => {
      setText('');
      setOptions(['', '', '', '']);
      setCorrect([]);
      setNumeric('');
      onDone();
    },
    onError: (e) => {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    },
  });

  function submit() {
    setError(null);
    const opts = options.map((t, i) => ({ id: LETTERS[i]!, text: t.trim() })).filter((o) => o.text);
    const body = {
      type,
      text,
      options: choice ? opts : undefined,
      correctOptionIds: choice ? correct : undefined,
      numericAnswer: type === 'NUMERIC' && numeric !== '' ? Number(numeric) : undefined,
      numericTolerance: Number(tolerance) || 0,
      marks: Number(marks),
      negativeMarks: Number(negative) || 0,
    };
    const parsed = examQuestionSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <div className="space-y-3">
      {error && <ErrorState message={error} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Type"
          options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))}
          value={type}
          onChange={(e) => {
            setType(e.target.value as Question['type']);
            setCorrect([]);
          }}
        />
        <Input
          label="Marks"
          type="number"
          step="0.5"
          min={0.5}
          value={marks}
          onChange={(e) => setMarks(e.target.value)}
          error={errors.marks}
        />
        <Input
          label="Negative marks"
          type="number"
          step="0.25"
          min={0}
          value={negative}
          onChange={(e) => setNegative(e.target.value)}
          error={errors.negativeMarks}
        />
      </div>
      <Textarea
        label="Question"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={errors.text}
      />
      {choice && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            Options — tick the correct one{type === 'MULTIPLE_CHOICE' ? 's' : ''}
          </legend>
          {options.map((o, i) => {
            const id = LETTERS[i]!;
            return (
              <div key={id} className="flex items-center gap-2">
                <input
                  type={type === 'SINGLE_CHOICE' ? 'radio' : 'checkbox'}
                  name="correct"
                  aria-label={`Option ${id} is correct`}
                  checked={correct.includes(id)}
                  onChange={(e) =>
                    setCorrect((c) =>
                      type === 'SINGLE_CHOICE'
                        ? [id]
                        : e.target.checked
                          ? [...c, id]
                          : c.filter((x) => x !== id),
                    )
                  }
                />
                <span className="w-4 font-mono text-sm">{id}</span>
                <input
                  className="surface w-full rounded-lg border px-3 py-1.5 text-sm"
                  aria-label={`Option ${id}`}
                  value={o}
                  onChange={(e) =>
                    setOptions((all) => all.map((x, j) => (j === i ? e.target.value : x)))
                  }
                />
              </div>
            );
          })}
          {(errors.correctOptionIds || errors.options) && (
            <p className="text-xs text-red-600">{errors.correctOptionIds ?? errors.options}</p>
          )}
          {options.length < 6 && (
            <Button variant="ghost" type="button" onClick={() => setOptions((o) => [...o, ''])}>
              + Add option
            </Button>
          )}
        </fieldset>
      )}
      {type === 'NUMERIC' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Correct value"
            type="number"
            step="any"
            value={numeric}
            onChange={(e) => setNumeric(e.target.value)}
            error={errors.numericAnswer}
          />
          <Input
            label="Tolerance (±)"
            type="number"
            step="any"
            min={0}
            value={tolerance}
            onChange={(e) => setTolerance(e.target.value)}
          />
        </div>
      )}
      <Button onClick={submit} loading={save.isPending}>
        Add question
      </Button>
    </div>
  );
}

function OfflineMarks({ examId, results }: { examId: string; results: Results }) {
  const qc = useQueryClient();
  const [scores, setScores] = useState<Record<string, string>>(() =>
    Object.fromEntries(results.rows.map((r) => [r.studentId, r.score?.toString() ?? ''])),
  );
  const save = useMutation({
    mutationFn: () =>
      api.put(`/exams/${examId}/results`, {
        marks: Object.entries(scores).map(([studentId, s]) => ({
          studentId,
          score: s === '' ? null : Number(s),
        })),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['exam-results', examId] }),
  });
  return (
    <div className="space-y-3">
      {save.error && <ErrorState message={errorMessage(save.error)} />}
      <ul className="divide-y divide-[var(--border)]">
        {results.rows.map((r) => (
          <li key={r.studentId} className="flex items-center justify-between gap-3 py-2">
            <span>
              {r.firstName} {r.lastName} <span className="muted text-xs">{r.studentCode}</span>
            </span>
            <input
              className="surface w-24 rounded-lg border px-2 py-1 text-right text-sm"
              type="number"
              min={0}
              step="0.5"
              aria-label={`Marks for ${r.firstName} ${r.lastName}`}
              value={scores[r.studentId] ?? ''}
              onChange={(e) => setScores((s) => ({ ...s, [r.studentId]: e.target.value }))}
            />
          </li>
        ))}
      </ul>
      <Button loading={save.isPending} onClick={() => save.mutate()}>
        Save marks
      </Button>
    </div>
  );
}

function GradeAttempt({
  examId,
  attemptId,
  onClose,
}: {
  examId: string;
  attemptId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: () =>
      api.get<{
        questions: (Question & {
          response: { text?: string } | null;
          awardedMarks: number | null;
        })[];
      }>(`/exams/${examId}/attempts/${attemptId}`),
  });
  const [awards, setAwards] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/exams/${examId}/attempts/${attemptId}/grade`, {
        awards: Object.entries(awards)
          .filter(([, v]) => v !== '')
          .map(([questionId, v]) => ({ questionId, marks: Number(v) })),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['exam-results', examId] });
      onClose();
    },
  });
  if (detail.isLoading) return <Loading />;
  const manual = detail.data?.questions.filter((q) => q.type === 'SHORT_TEXT' && q.response) ?? [];
  return (
    <div className="mt-3 space-y-3 rounded-lg border p-3">
      {save.error && <ErrorState message={errorMessage(save.error)} />}
      {manual.length === 0 && <p className="muted text-sm">No short answers to mark.</p>}
      {manual.map((q) => (
        <div key={q.id} className="space-y-1">
          <p className="text-sm font-medium">{q.text}</p>
          <p className="rounded bg-black/[0.03] p-2 text-sm dark:bg-white/[0.04]">
            {q.response?.text}
          </p>
          <Input
            label={`Marks (max ${Number(q.marks)})`}
            type="number"
            min={0}
            max={Number(q.marks)}
            step="0.5"
            value={awards[q.id] ?? q.awardedMarks?.toString() ?? ''}
            onChange={(e) => setAwards((a) => ({ ...a, [q.id]: e.target.value }))}
          />
        </div>
      ))}
      <div className="flex gap-2">
        <Button
          loading={save.isPending}
          disabled={!Object.keys(awards).length}
          onClick={() => save.mutate()}
        >
          Save marks
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export default function ExamDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [grading, setGrading] = useState<string | null>(null);
  const exam = useQuery({
    queryKey: ['exam', id],
    queryFn: () => api.get<ExamRow & { questions: Question[] }>(`/exams/${id}`),
  });
  const results = useQuery({
    queryKey: ['exam-results', id],
    queryFn: () => api.get<Results>(`/exams/${id}/results`),
    enabled: exam.data ? exam.data.status !== 'DRAFT' : false,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['exam', id] });
    void qc.invalidateQueries({ queryKey: ['exam-results', id] });
  };
  const action = useMutation({
    mutationFn: (path: string) => api.post(`/exams/${id}/${path}`),
    onSuccess: refresh,
  });
  const removeQ = useMutation({
    mutationFn: (qid: string) => api.delete(`/exams/${id}/questions/${qid}`),
    onSuccess: refresh,
  });

  if (exam.isLoading) return <Loading />;
  if (exam.error) return <ErrorState message={errorMessage(exam.error)} />;
  const e = exam.data!;
  const draft = e.status === 'DRAFT';

  return (
    <>
      <BackLink href="/exams">All exams</BackLink>
      <PageHeader
        eyebrow={`${e.subject?.name ?? 'Exam'} · ${e.mode === 'ONLINE' ? `Online, ${e.durationMinutes} min` : 'Offline'}`}
        title={e.title}
        description={`${e.batch.name} · ${formatDateTime(e.startsAt)} – ${formatDateTime(e.endsAt)}`}
        actions={
          <>
            <StatusBadge status={e.status} />
            {draft && (
              <Button loading={action.isPending} onClick={() => action.mutate('publish')}>
                Publish
              </Button>
            )}
            {e.status === 'PUBLISHED' && (
              <Button loading={action.isPending} onClick={() => action.mutate('results/publish')}>
                Release results
              </Button>
            )}
          </>
        }
      />
      {action.error && (
        <div className="mb-4">
          <ErrorState message={errorMessage(action.error)} />
        </div>
      )}
      {results.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Attempted"
            icon="users"
            value={`${results.data.stats.attempted}/${results.data.rows.length}`}
            hint={
              results.data.rows.length
                ? `${Math.round((results.data.stats.attempted / results.data.rows.length) * 100)}% of the batch`
                : undefined
            }
          />
          <Stat
            label="Awaiting hand-marking"
            icon="pencil"
            tone={results.data.stats.pendingManualGrading ? 'amber' : 'slate'}
            value={results.data.stats.pendingManualGrading}
          />
          <Stat
            label="Average"
            icon="chart"
            tone="violet"
            value={results.data.stats.average ?? '—'}
            hint={
              results.data.stats.average != null
                ? `${Math.round((results.data.stats.average / Number(e.maxMarks)) * 100)}% of ${Number(e.maxMarks)}`
                : undefined
            }
          />
          <Stat
            label="Highest"
            icon="trophy"
            tone="green"
            value={results.data.stats.highest ?? '—'}
            hint={`out of ${Number(e.maxMarks)}`}
          />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {e.mode === 'ONLINE' && (
          <Card title={`Questions (${e.questions.length}) · ${Number(e.maxMarks)} marks`}>
            {e.questions.length === 0 && <EmptyState title="No questions yet" />}
            <ol className="space-y-4">
              {e.questions.map((q) => (
                <li key={q.id} className="space-y-1 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">
                      {q.position}. {q.text}
                    </p>
                    {draft && (
                      <Button
                        variant="ghost"
                        onClick={() => removeQ.mutate(q.id)}
                        aria-label={`Delete question ${q.position}`}
                      >
                        ✕
                      </Button>
                    )}
                  </div>
                  {q.options && (
                    <ul className="muted ml-4">
                      {q.options.map((o) => (
                        <li key={o.id}>
                          {o.id}) {o.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="muted text-xs">
                    {TYPE_LABEL[q.type]} · +{Number(q.marks)}
                    {Number(q.negativeMarks) ? ` / −${Number(q.negativeMarks)}` : ''} · answer:{' '}
                    <AnswerKey q={q} />
                  </p>
                </li>
              ))}
            </ol>
            {draft && (
              <div className="mt-6 border-t border-[var(--border)] pt-4">
                <h3 className="mb-3 font-medium">Add a question</h3>
                <QuestionForm examId={id} onDone={refresh} />
              </div>
            )}
          </Card>
        )}
        {draft && e.mode === 'OFFLINE' && (
          <Card title="Offline exam">
            <Notice tone="info">Publish the exam to start entering marks.</Notice>
          </Card>
        )}
        {results.data && (
          <Card
            title="Results"
            icon="trophy"
            description={
              e.passMarks != null
                ? `Pass mark ${Number(e.passMarks)} of ${Number(e.maxMarks)}`
                : undefined
            }
            className={e.mode === 'OFFLINE' ? 'lg:col-span-2' : undefined}
          >
            {e.mode === 'OFFLINE' && e.status === 'PUBLISHED' ? (
              <OfflineMarks examId={id} results={results.data} />
            ) : !results.data.rows.length ? (
              <EmptyState icon="users" title="No students in this batch" />
            ) : (
              <ul className="-mx-2 space-y-0.5">
                {[...results.data.rows]
                  .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))
                  .map((r) => {
                    const max = Number(e.maxMarks);
                    const pct = r.score !== null && max ? (r.score / max) * 100 : 0;
                    const pass =
                      e.passMarks != null && r.score !== null
                        ? r.score >= Number(e.passMarks)
                        : null;
                    return (
                      <li
                        key={r.studentId}
                        className="rounded-xl px-2 py-2.5 hover:bg-[var(--surface-2)]"
                      >
                        <div className="flex items-center gap-3">
                          <RankBadge rank={r.score !== null ? r.rank : null} />
                          <div className="min-w-0 flex-1">
                            <Person
                              name={`${r.firstName} ${r.lastName}`}
                              sub={r.studentCode}
                              size="sm"
                            />
                          </div>
                          {r.score !== null ? (
                            <div className="flex w-40 shrink-0 items-center gap-3 sm:w-56">
                              <ProgressBar
                                value={pct}
                                className="hidden flex-1 sm:block"
                                label="Score"
                              />
                              <span className="w-14 text-right text-sm font-semibold tabular-nums">
                                {r.score}
                                <span className="muted text-xs font-normal">/{max}</span>
                              </span>
                              {pass !== null && (
                                <Badge color={pass ? 'green' : 'red'}>
                                  {pass ? 'Pass' : 'Fail'}
                                </Badge>
                              )}
                            </div>
                          ) : (
                            <span className="flex shrink-0 items-center gap-2">
                              {r.status === null && <Badge>Not attempted</Badge>}
                              {r.status === 'IN_PROGRESS' && (
                                <Badge color="blue">In progress</Badge>
                              )}
                              {r.status === 'SUBMITTED' && e.status === 'PUBLISHED' && (
                                <Button variant="secondary" onClick={() => setGrading(r.attemptId)}>
                                  Mark answers
                                </Button>
                              )}
                            </span>
                          )}
                        </div>
                        {grading && grading === r.attemptId && (
                          <GradeAttempt
                            examId={id}
                            attemptId={grading}
                            onClose={() => setGrading(null)}
                          />
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
