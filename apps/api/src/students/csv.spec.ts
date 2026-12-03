import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses quoted fields, escaped quotes, CRLF and a BOM', () => {
    const r = parseCsv('﻿name,note\r\n"Rao, A","said ""hi"""\r\nB,plain\r\n');
    expect(r.errors).toEqual([]);
    expect(r.headers).toEqual(['name', 'note']);
    expect(r.rows).toEqual([
      { name: 'Rao, A', note: 'said "hi"' },
      { name: 'B', note: 'plain' },
    ]);
  });

  it('reports ragged rows and unterminated quotes', () => {
    expect(parseCsv('a,b\n1\n').errors[0]).toMatch(/Row 2/);
    expect(parseCsv('a\n"oops\n').errors).toContain('Unterminated quoted field');
  });

  it('ignores blank lines and handles empty input', () => {
    expect(parseCsv('a\n\n1\n\n').rows).toEqual([{ a: '1' }]);
    expect(parseCsv('').errors).toEqual(['CSV is empty']);
  });
});
