/**
 * Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). Returns rows as
 * header-keyed records. Kept dependency-free and strict: ragged rows are reported, not guessed.
 */
export function parseCsv(text: string): {
  headers: string[];
  rows: Record<string, string>[];
  errors: string[];
} {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') inQuotes = true;
    else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || record.length) {
    record.push(field);
    records.push(record);
  }

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''));
  const [headerRow, ...dataRows] = nonEmpty;
  const errors: string[] = [];
  if (inQuotes) errors.push('Unterminated quoted field');
  if (!headerRow) return { headers: [], rows: [], errors: ['CSV is empty'] };
  const headers = headerRow.map((h) => h.trim());
  const rows = dataRows.map((r, idx) => {
    if (r.length !== headers.length)
      errors.push(`Row ${idx + 2}: expected ${headers.length} columns, found ${r.length}`);
    return Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()]));
  });
  return { headers, rows, errors };
}
