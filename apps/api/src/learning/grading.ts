import type { QuestionType } from '@prisma/client';

export interface GradableQuestion {
  type: QuestionType;
  marks: number;
  negativeMarks: number;
  /** Choice: string[]; numeric: { value, tolerance }; short text: null. */
  answerKey: unknown;
}

export interface AnswerResponse {
  optionIds?: string[];
  value?: number;
  text?: string;
}

export const isAnswered = (r: AnswerResponse | null | undefined): boolean =>
  Boolean(
    r && ((r.optionIds && r.optionIds.length) || typeof r.value === 'number' || r.text?.trim()),
  );

/**
 * Marks for one answer. Returns null when the question needs manual marking.
 * Choice questions are all-or-nothing; wrong answers attract negative marks, blanks score 0.
 */
export function gradeAnswer(
  q: GradableQuestion,
  r: AnswerResponse | null | undefined,
): number | null {
  if (q.type === 'SHORT_TEXT') return isAnswered(r) ? null : 0;
  if (!isAnswered(r)) return 0;
  let correct = false;
  if (q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE') {
    const key = new Set((q.answerKey as string[]) ?? []);
    const given = new Set(r!.optionIds ?? []);
    correct = key.size === given.size && [...given].every((g) => key.has(g));
  } else if (q.type === 'NUMERIC') {
    const key = q.answerKey as { value: number; tolerance?: number };
    correct =
      typeof r!.value === 'number' && Math.abs(r!.value - key.value) <= (key.tolerance ?? 0) + 1e-9;
  }
  if (correct) return q.marks;
  return q.negativeMarks > 0 ? -q.negativeMarks : 0;
}

/** Deterministic shuffle (per attempt) so a refresh shows the same order. */
export function seededOrder<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0;
    return h / 2 ** 32;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Standard competition ranking (1, 2, 2, 4). */
export function rankOf(score: number, all: number[]): number {
  return all.filter((s) => s > score).length + 1;
}
