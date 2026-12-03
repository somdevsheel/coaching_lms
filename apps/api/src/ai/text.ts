/** Pure helpers for the AI assistant: chunking, search queries and cost estimates. */

const TARGET = 1200;
const OVERLAP = 150;
const MAX_CHUNKS_PER_SOURCE = 400;

/**
 * Splits text into ~1200-character chunks on paragraph/sentence boundaries, with a short overlap
 * so an idea cut at a boundary is still retrievable from either side.
 */
export function chunkText(raw: string): string[] {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return [];
  const pieces = text
    .split(/\n\n+/)
    .flatMap((p) => (p.length <= TARGET ? [p] : splitLong(p)))
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 2 > TARGET) {
      chunks.push(current);
      const tail = current.slice(-OVERLAP);
      const cut = tail.indexOf(' ');
      current = (cut >= 0 ? tail.slice(cut + 1) : tail) + '\n\n' + piece;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
    if (chunks.length >= MAX_CHUNKS_PER_SOURCE) break;
  }
  if (current && chunks.length < MAX_CHUNKS_PER_SOURCE) chunks.push(current);
  return chunks;
}

function splitLong(p: string): string[] {
  const sentences = p.match(/[^.!?\n]+[.!?]*\s*/g) ?? [p];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (s.length > TARGET) {
      if (cur) out.push(cur);
      cur = '';
      for (let i = 0; i < s.length; i += TARGET) out.push(s.slice(i, i + TARGET));
      continue;
    }
    if (cur.length + s.length > TARGET) {
      out.push(cur);
      cur = s;
    } else cur += s;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * An OR query for Postgres `to_tsquery` from a free-text question. Only [a-z0-9] terms are kept,
 * so user input can never inject tsquery syntax; stop words are dropped by Postgres itself.
 */
export function orTsQuery(question: string): string | null {
  const terms = [
    ...new Set(
      question
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && w.length <= 40),
    ),
  ].slice(0, 24);
  return terms.length ? terms.join(' | ') : null;
}

/** USD per million tokens (list prices). Cache writes are billed at 1.25× input. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Estimated cost in millionths of a dollar, or null when the model has no known price. */
export function estimateCostMicroUsd(model: string, u: TokenUsage): number | null {
  const p = PRICES[model];
  if (!p) return null;
  // $/MTok × tokens = µ$ exactly.
  return Math.round(
    u.inputTokens * p.input +
      u.outputTokens * p.output +
      u.cacheReadTokens * p.cacheRead +
      u.cacheWriteTokens * p.input * 1.25,
  );
}

/** Start of the current day and month in India Standard Time, as UTC instants. */
export function istPeriodStarts(now = new Date()): { day: Date; month: Date } {
  const offset = 330 * 60_000;
  const ist = new Date(now.getTime() + offset);
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - offset;
  const month = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - offset;
  return { day: new Date(day), month: new Date(month) };
}
