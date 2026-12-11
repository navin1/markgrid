// RFC 4180 CSV parsing/serialization with delimiter detection, BOM and line-ending tracking.

export type Delimiter = ',' | ';' | '\t' | '|';
export type LineEnding = '\n' | '\r\n';

export interface CsvOptions {
  delimiter: Delimiter;
  bom: boolean;
  lineEnding: LineEnding;
}

export interface CsvParseResult extends CsvOptions {
  rows: string[][];
  warnings: string[];
}

export const DEFAULT_CSV_OPTIONS: CsvOptions = { delimiter: ',', bom: false, lineEnding: '\r\n' };

export const DELIMITER_LABELS: Record<Delimiter, string> = {
  ',': 'Comma (,)',
  ';': 'Semicolon (;)',
  '\t': 'Tab',
  '|': 'Pipe (|)',
};

const CANDIDATES: Delimiter[] = [',', ';', '\t', '|'];

/** Count delimiter occurrences per line (outside quotes) over the first lines and pick the most consistent. */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, 64 * 1024);
  let best: Delimiter = ',';
  let bestScore = 0;
  for (const d of CANDIDATES) {
    const counts: number[] = [];
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < sample.length && counts.length < 20; i++) {
      const ch = sample[i];
      if (ch === '"') {
        if (inQuotes && sample[i + 1] === '"') i++;
        else inQuotes = !inQuotes;
      } else if (!inQuotes && ch === d) count++;
      else if (!inQuotes && (ch === '\n' || ch === '\r')) {
        if (ch === '\r' && sample[i + 1] === '\n') i++;
        counts.push(count);
        count = 0;
      }
    }
    if (count > 0 || counts.length === 0) counts.push(count);
    const nonZero = counts.filter((c) => c > 0);
    if (!nonZero.length) continue;
    const first = nonZero[0];
    const consistent = counts.filter((c) => c === first).length / counts.length;
    const score = consistent * 10 + Math.min(first, 10) / 10;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

export function parseCsv(input: string, opts: { delimiter?: Delimiter } = {}): CsvParseResult {
  const warnings: string[] = [];
  let text = input;
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const lineEnding: LineEnding = /\r\n/.test(text.slice(0, 64 * 1024)) || !/\n/.test(text) ? '\r\n' : '\n';
  const delimiter = opts.delimiter ?? detectDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let quotedField = false;
  let strayQuote = false;
  const n = text.length;

  for (let i = 0; i < n; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (field === '' && !quotedField) {
        inQuotes = true;
        quotedField = true;
      } else {
        // Lenient: a quote in the middle of an unquoted field is kept literally.
        field += ch;
        strayQuote = true;
      }
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      quotedField = false;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      quotedField = false;
    } else {
      field += ch;
    }
  }
  if (inQuotes) warnings.push('The file ends inside a quoted field; the rest of the file was read into the last cell.');
  if (strayQuote) warnings.push('Some fields contain unescaped quote characters; they were kept as literal text.');
  // Last record (no trailing newline)
  if (field !== '' || quotedField || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const widths = new Set(rows.map((r) => r.length));
  if (widths.size > 1) warnings.push('Rows have different numbers of fields; missing cells are shown empty.');
  return { rows, delimiter, bom, lineEnding, warnings };
}

export function needsQuoting(field: string, delimiter: string): boolean {
  return (
    field.includes(delimiter) ||
    field.includes('"') ||
    field.includes('\n') ||
    field.includes('\r') ||
    /^\s|\s$/.test(field)
  );
}

export function serializeCsv(rows: string[][], opts: Partial<CsvOptions> = {}): string {
  const { delimiter, bom, lineEnding } = { ...DEFAULT_CSV_OPTIONS, ...opts };
  const body = rows
    .map((row) =>
      row.map((f) => (needsQuoting(f, delimiter) ? `"${f.replace(/"/g, '""')}"` : f)).join(delimiter),
    )
    .join(lineEnding);
  return (bom ? '﻿' : '') + body + (rows.length ? lineEnding : '');
}
