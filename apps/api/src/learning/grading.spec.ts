import { gradeAnswer, rankOf, seededOrder } from './grading';

const single = { type: 'SINGLE_CHOICE' as const, marks: 4, negativeMarks: 1, answerKey: ['b'] };
const multi = {
  type: 'MULTIPLE_CHOICE' as const,
  marks: 4,
  negativeMarks: 2,
  answerKey: ['a', 'c'],
};
const numeric = {
  type: 'NUMERIC' as const,
  marks: 3,
  negativeMarks: 0,
  answerKey: { value: 9.81, tolerance: 0.05 },
};
const text = { type: 'SHORT_TEXT' as const, marks: 5, negativeMarks: 0, answerKey: null };

describe('gradeAnswer', () => {
  it('awards, penalises and ignores blanks for single choice', () => {
    expect(gradeAnswer(single, { optionIds: ['b'] })).toBe(4);
    expect(gradeAnswer(single, { optionIds: ['a'] })).toBe(-1);
    expect(gradeAnswer(single, { optionIds: [] })).toBe(0);
    expect(gradeAnswer(single, null)).toBe(0);
  });

  it('is all-or-nothing for multiple choice regardless of order', () => {
    expect(gradeAnswer(multi, { optionIds: ['c', 'a'] })).toBe(4);
    expect(gradeAnswer(multi, { optionIds: ['a'] })).toBe(-2);
    expect(gradeAnswer(multi, { optionIds: ['a', 'b', 'c'] })).toBe(-2);
  });

  it('applies numeric tolerance', () => {
    expect(gradeAnswer(numeric, { value: 9.8 })).toBe(3);
    expect(gradeAnswer(numeric, { value: 9.86 })).toBe(3);
    expect(gradeAnswer(numeric, { value: 9.9 })).toBe(0);
  });

  it('leaves answered short text for manual marking', () => {
    expect(gradeAnswer(text, { text: 'Newton' })).toBeNull();
    expect(gradeAnswer(text, { text: '  ' })).toBe(0);
  });
});

describe('helpers', () => {
  it('shuffles deterministically per seed and keeps all items', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededOrder(items, 'x')).toEqual(seededOrder(items, 'x'));
    expect([...seededOrder(items, 'y')].sort()).toEqual(items);
  });

  it('ranks ties equally', () => {
    expect(rankOf(90, [100, 90, 90, 80])).toBe(2);
    expect(rankOf(80, [100, 90, 90, 80])).toBe(4);
  });
});
