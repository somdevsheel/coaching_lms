'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  Notice,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Citation {
  n: number;
  lessonId: string;
  title: string;
}
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[] | null;
}
interface Status {
  enabled: boolean;
  remainingToday: number;
  dailyLimit: number;
}
interface ConversationRow {
  id: string;
  title: string;
  updatedAt: string;
  course: { id: string; title: string };
}

function Sources({ citations }: { citations?: Citation[] | null }) {
  if (!citations?.length) return null;
  return (
    <ol className="mt-2 space-y-0.5 text-xs">
      {citations.map((c) => (
        <li key={c.n}>
          [{c.n}]{' '}
          <Link href={`/learn/lesson/${c.lessonId}`} className="text-brand-600 hover:underline">
            {c.title}
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Tutor({ courseId, status }: { courseId: string; status: Status }) {
  const qc = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const history = useQuery({
    queryKey: ['ai-conversations', courseId],
    queryFn: () => api.get<ConversationRow[]>('/ai/conversations', { courseId }),
  });
  useEffect(() => {
    setConversationId(null);
    setMessages([]);
  }, [courseId]);

  const open = async (id: string) => {
    const c = await api.get<{ id: string; messages: ChatMessage[] }>(`/ai/conversations/${id}`);
    setConversationId(c.id);
    setMessages(c.messages);
  };
  const ask = useMutation({
    mutationFn: (q: string) =>
      api.post<{ conversationId: string; message: ChatMessage; grounded: boolean }>(
        '/ai/tutor/ask',
        { courseId, question: q, conversationId: conversationId ?? undefined },
      ),
    onMutate: (q) =>
      setMessages((m) => [...m, { id: `pending-${Date.now()}`, role: 'user', content: q }]),
    onSuccess: (res) => {
      setConversationId(res.conversationId);
      setMessages((m) => [...m, res.message]);
      setQuestion('');
      void qc.invalidateQueries({ queryKey: ['ai-conversations', courseId] });
      void qc.invalidateQueries({ queryKey: ['ai-status'] });
    },
    onError: () => setMessages((m) => m.slice(0, -1)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim().length >= 3) ask.mutate(question.trim());
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_16rem]">
      <Card
        title="Ask about this course"
        actions={
          <Button
            variant="ghost"
            onClick={() => {
              setConversationId(null);
              setMessages([]);
            }}
          >
            New chat
          </Button>
        }
      >
        <div className="space-y-3">
          {!messages.length && (
            <p className="muted text-sm">
              Answers draw on this course&apos;s published lessons and cite them. The assistant can
              make mistakes, so check important points with your teacher.
            </p>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === 'user'
                  ? 'bg-brand-50 dark:bg-brand-700/20 ml-auto max-w-[85%] rounded-xl px-3 py-2 text-sm'
                  : 'surface max-w-[95%] rounded-xl border px-3 py-2 text-sm'
              }
            >
              <p className="whitespace-pre-wrap">{m.content}</p>
              {m.role === 'assistant' && <Sources citations={m.citations} />}
            </div>
          ))}
          {ask.isPending && <p className="muted text-sm">Thinking…</p>}
          {ask.error && <ErrorState message={errorMessage(ask.error)} />}
          <form onSubmit={submit} className="space-y-2">
            <Textarea
              label="Your question"
              rows={3}
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Can you explain the second step of this derivation?"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="muted text-xs">
                {status.remainingToday} of {status.dailyLimit} questions left today
              </span>
              <Button type="submit" loading={ask.isPending} disabled={question.trim().length < 3}>
                Ask
              </Button>
            </div>
          </form>
        </div>
      </Card>
      <Card title="Earlier chats">
        {history.isLoading ? (
          <Loading />
        ) : !history.data?.length ? (
          <p className="muted text-sm">None yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {history.data.map((c) => (
              <li key={c.id}>
                <button
                  className={`w-full truncate rounded px-2 py-1 text-left hover:bg-black/5 dark:hover:bg-white/5 ${c.id === conversationId ? 'font-medium' : ''}`}
                  onClick={() => void open(c.id)}
                  title={c.title}
                >
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TeacherAssistant({ courseId }: { courseId: string }) {
  const [kind, setKind] = useState('QUIZ');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('5');
  const [minutes, setMinutes] = useState('60');
  const [notes, setNotes] = useState('');
  const run = useMutation({
    mutationFn: () =>
      api.post<{ draft: string; citations: Citation[]; grounded: boolean }>('/ai/teacher/assist', {
        courseId,
        kind,
        topic,
        count: kind === 'QUIZ' ? Number(count) : undefined,
        minutes: kind === 'LESSON_PLAN' ? Number(minutes) : undefined,
        notes: notes || undefined,
      }),
  });
  return (
    <Card title="Teacher assistant">
      <form
        className="grid gap-3 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Select
          label="Draft"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          options={[
            { value: 'QUIZ', label: 'Practice questions (MCQ)' },
            { value: 'SUMMARY', label: 'Revision summary' },
            { value: 'LESSON_PLAN', label: 'Lesson plan' },
          ]}
        />
        <Input
          label="Topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={300}
        />
        {kind === 'QUIZ' && (
          <Input
            label="Number of questions"
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        )}
        {kind === 'LESSON_PLAN' && (
          <Input
            label="Class length (minutes)"
            type="number"
            min={15}
            max={240}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        )}
        <div className="md:col-span-2">
          <Textarea
            label="Notes (optional)"
            rows={2}
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="md:col-span-2">
          <Button type="submit" loading={run.isPending} disabled={topic.trim().length < 3}>
            Generate draft
          </Button>
        </div>
      </form>
      {run.error && (
        <div className="mt-3">
          <ErrorState message={errorMessage(run.error)} />
        </div>
      )}
      {run.data && (
        <div className="mt-4 space-y-2">
          <Notice tone="info">
            This is a draft. Nothing has been saved or published: review it, then copy what you want
            into an exam, assignment or lesson.
            {!run.data.grounded &&
              ' No matching lessons were found, so it is not based on your course material.'}
          </Notice>
          <pre className="surface max-h-[28rem] overflow-auto rounded-lg border p-3 text-sm whitespace-pre-wrap">
            {run.data.draft}
          </pre>
          <Sources citations={run.data.citations} />
          <Button
            variant="secondary"
            onClick={() => void navigator.clipboard.writeText(run.data!.draft)}
          >
            Copy
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function AiPage() {
  const { user } = useAuth();
  const courses = useQuery({
    queryKey: ['my-courses'],
    queryFn: () => api.get<{ id: string; title: string }[]>('/my/courses'),
  });
  const status = useQuery({
    queryKey: ['ai-status'],
    queryFn: () => api.get<Status>('/ai/status'),
  });
  const [courseId, setCourseId] = useState('');
  const selected = courseId || courses.data?.[0]?.id || '';
  const teacher = user?.type === 'TEACHER';

  return (
    <>
      <PageHeader
        title="AI assistant"
        description={
          teacher
            ? 'Draft practice questions, summaries and lesson plans from your course material.'
            : 'Get help with your course, with answers linked to the lessons they come from.'
        }
        actions={
          courses.data && courses.data.length > 1 ? (
            <Select
              label="Course"
              value={selected}
              onChange={(e) => setCourseId(e.target.value)}
              options={courses.data.map((c) => ({ value: c.id, label: c.title }))}
            />
          ) : undefined
        }
      />
      {courses.isLoading || status.isLoading ? (
        <Loading />
      ) : courses.error || status.error ? (
        <ErrorState message={errorMessage(courses.error ?? status.error)} />
      ) : !status.data!.enabled ? (
        <Notice tone="info">The AI assistant has not been set up for this institute yet.</Notice>
      ) : !selected ? (
        <EmptyState title="No courses yet" />
      ) : (
        <div className="space-y-5">
          {teacher && <TeacherAssistant courseId={selected} />}
          <Tutor courseId={selected} status={status.data!} />
        </div>
      )}
    </>
  );
}
