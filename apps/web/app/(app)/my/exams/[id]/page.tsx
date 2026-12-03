'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, ErrorState, Loading, Notice, PageHeader } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

interface Paper {
  exam: { id: string; title: string; instructions: string | null; maxMarks: number };
  deadlineAt: string;
  serverTime: string;
  questions: {
    id: string;
    type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'NUMERIC' | 'SHORT_TEXT';
    text: string;
    options: { id: string; text: string }[] | null;
    marks: number;
    negativeMarks: number;
  }[];
  answers: Record<string, Answer>;
}
interface Answer {
  optionIds?: string[];
  value?: number;
  text?: string;
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function TakeExamPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  // Starting is idempotent: it resumes an attempt already in progress.
  const paper = useQuery({
    queryKey: ['paper', id],
    queryFn: () => api.post<Paper>(`/exams/${id}/start`),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const dirty = useRef<Set<string>>(new Set());
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!paper.data) return;
    setAnswers(paper.data.answers);
    // Trust the server clock for the countdown.
    setSkew(new Date(paper.data.serverTime).getTime() - Date.now());
  }, [paper.data]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const flush = useCallback(async () => {
    if (!dirty.current.size) return;
    const ids = [...dirty.current];
    dirty.current.clear();
    await api.put(`/exams/${id}/answers`, {
      answers: ids.map((questionId) => ({ questionId, ...answers[questionId] })),
    });
    setSavedAt(new Date());
  }, [answers, id]);

  const [saveError, setSaveError] = useState(false);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const saving = useRef(false);
  // One timer for the page's lifetime; it always calls the latest flush.
  useEffect(() => {
    const t = setInterval(async () => {
      if (!dirty.current.size || saving.current) return;
      saving.current = true;
      const pending = new Set(dirty.current);
      try {
        await flushRef.current();
        setSaveError(false);
      } catch {
        pending.forEach((q) => dirty.current.add(q));
        setSaveError(true);
      } finally {
        saving.current = false;
      }
    }, 5000);
    return () => clearInterval(t);
  }, []);

  const submit = useMutation({
    mutationFn: async () => {
      await flush();
      return api.post(`/exams/${id}/submit`);
    },
    onSuccess: () => router.replace('/my/exams'),
  });

  const remaining = paper.data ? new Date(paper.data.deadlineAt).getTime() - (now + skew) : 0;
  const autoSubmitted = useRef(false);
  useEffect(() => {
    if (paper.data && remaining <= 0 && !autoSubmitted.current) {
      autoSubmitted.current = true;
      // The server also auto-submits at the deadline; either way we leave the paper.
      submit.mutate(undefined, { onError: () => router.replace('/my/exams') });
    }
  }, [remaining, paper.data, submit, router]);

  const set = (qid: string, a: Answer) => {
    dirty.current.add(qid);
    setAnswers((s) => ({ ...s, [qid]: a }));
  };

  if (paper.isLoading) return <Loading label="Opening exam…" />;
  if (paper.error)
    return (
      <ErrorState message={errorMessage(paper.error)} onRetry={() => router.replace('/my/exams')} />
    );
  const p = paper.data!;
  const answered = p.questions.filter((q) => {
    const a = answers[q.id];
    return a && ((a.optionIds?.length ?? 0) > 0 || typeof a.value === 'number' || a.text?.trim());
  }).length;

  return (
    <>
      <PageHeader
        title={p.exam.title}
        description={`${p.questions.length} questions · ${p.exam.maxMarks} marks`}
      />
      <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-[var(--surface)] px-4 py-3">
        <span
          className={`font-mono text-lg tabular-nums ${remaining < 60_000 ? 'text-red-600' : ''}`}
          role="timer"
          aria-live="off"
        >
          ⏱ {fmt(remaining)}
        </span>
        <span className="muted text-sm">
          {answered}/{p.questions.length} answered
          {savedAt ? ` · saved ${savedAt.toLocaleTimeString()}` : ''}
          {saveError ? ' · could not save, retrying' : ''}
        </span>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          Submit
        </Button>
      </div>
      {p.exam.instructions && (
        <div className="mb-4">
          <Notice tone="info">{p.exam.instructions}</Notice>
        </div>
      )}
      {confirm && (
        <div className="mb-4">
          <Card title="Submit your answers?">
            <p className="mb-3 text-sm">
              You have answered {answered} of {p.questions.length} questions. You cannot change
              answers after submitting.
            </p>
            {submit.error && <ErrorState message={errorMessage(submit.error)} />}
            <div className="flex gap-2">
              <Button variant="danger" loading={submit.isPending} onClick={() => submit.mutate()}>
                Submit now
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                Keep working
              </Button>
            </div>
          </Card>
        </div>
      )}
      <ol className="space-y-4">
        {p.questions.map((q, i) => {
          const a = answers[q.id] ?? {};
          return (
            <li key={q.id}>
              <Card>
                <p className="mb-1 font-medium">
                  {i + 1}. {q.text}
                </p>
                <p className="muted mb-3 text-xs">
                  +{q.marks}
                  {q.negativeMarks ? ` / −${q.negativeMarks} for a wrong answer` : ''}
                  {q.type === 'MULTIPLE_CHOICE' ? ' · select all that apply' : ''}
                </p>
                {q.options && (
                  <fieldset className="space-y-2">
                    <legend className="sr-only">Question {i + 1}</legend>
                    {q.options.map((o) => {
                      const checked = a.optionIds?.includes(o.id) ?? false;
                      return (
                        <label
                          key={o.id}
                          className="flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <input
                            type={q.type === 'SINGLE_CHOICE' ? 'radio' : 'checkbox'}
                            name={q.id}
                            checked={checked}
                            onChange={(e) =>
                              set(q.id, {
                                optionIds:
                                  q.type === 'SINGLE_CHOICE'
                                    ? [o.id]
                                    : e.target.checked
                                      ? [...(a.optionIds ?? []), o.id]
                                      : (a.optionIds ?? []).filter((x) => x !== o.id),
                              })
                            }
                          />
                          <span>{o.text}</span>
                        </label>
                      );
                    })}
                    {(a.optionIds?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        className="text-brand-600 text-xs underline"
                        onClick={() => set(q.id, { optionIds: [] })}
                      >
                        Clear answer
                      </button>
                    )}
                  </fieldset>
                )}
                {q.type === 'NUMERIC' && (
                  <input
                    type="number"
                    step="any"
                    aria-label={`Answer to question ${i + 1}`}
                    className="surface w-48 rounded-lg border px-3 py-2 text-sm"
                    value={a.value ?? ''}
                    onChange={(e) =>
                      set(q.id, e.target.value === '' ? {} : { value: Number(e.target.value) })
                    }
                  />
                )}
                {q.type === 'SHORT_TEXT' && (
                  <textarea
                    rows={4}
                    aria-label={`Answer to question ${i + 1}`}
                    className="surface w-full rounded-lg border px-3 py-2 text-sm"
                    value={a.text ?? ''}
                    onChange={(e) => set(q.id, { text: e.target.value })}
                  />
                )}
              </Card>
            </li>
          );
        })}
      </ol>
    </>
  );
}
