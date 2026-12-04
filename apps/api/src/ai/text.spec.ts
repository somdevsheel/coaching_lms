import { chunkText, estimateCostMicroUsd, istPeriodStarts, orTsQuery } from './text';

describe('chunkText', () => {
  it('keeps short text whole and drops empty input', () => {
    expect(chunkText('  \n\n ')).toEqual([]);
    expect(chunkText('One paragraph.\r\n\r\n\r\nTwo.')).toEqual(['One paragraph.\n\nTwo.']);
  });

  it('splits long text into bounded, overlapping chunks without losing words', () => {
    const para = (i: number) => `Paragraph ${i}. ` + 'word '.repeat(60).trim() + '.';
    const text = Array.from({ length: 20 }, (_, i) => para(i)).join('\n\n');
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1200 + 150 + 400);
    for (let i = 0; i < 20; i++)
      expect(chunks.some((c) => c.includes(`Paragraph ${i}.`))).toBe(true);
  });

  it('breaks a single huge paragraph on sentences', () => {
    const text = Array.from({ length: 100 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toContain('Sentence number 99 is here.');
  });
});

describe('orTsQuery', () => {
  it('builds an OR query of safe terms only', () => {
    expect(orTsQuery("What's Newton's 2nd law? (F = m*a)")).toBe('what | newton | 2nd | law');
    expect(orTsQuery("') | !evil & <-> :*")).toBe('evil');
    expect(orTsQuery('?!')).toBeNull();
  });
});

describe('estimateCostMicroUsd', () => {
  it('prices known models and returns null for unknown ones', () => {
    const u = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 };
    expect(estimateCostMicroUsd('claude-opus-5-5', u)).toBe(8000);
    expect(estimateCostMicroUsd('claude-haiku-5-5', u)).toBe(200);
    expect(estimateCostMicroUsd('some-other-model', u)).toBeNull();
  });
});

describe('istPeriodStarts', () => {
  it('uses Indian midnight and month start', () => {
    // 2026-03-01 00:10 IST = 2026-02-28 18:40 UTC
    const { day, month } = istPeriodStarts(new Date('2026-02-28T18:40:00Z'));
    expect(day.toISOString()).toBe('2026-02-28T18:30:00.000Z');
    expect(month.toISOString()).toBe('2026-02-28T18:30:00.000Z');
  });
});
