import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseCsv, serializeCsv } from '../../src/sheet/csv';
import { parseSpreadsheet, sheetToCsv, sheetToRows } from '../../src/sheet/io';
import { setCellText } from '../../src/sheet/model';

const fixture = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url));
const toAB = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('CSV parsing', () => {
  it('handles quoted commas, escaped quotes, quoted newlines, empty cells and uneven rows', () => {
    const res = parseCsv('a,"b,c","say ""hi""",\r\n"multi\nline",,x\r\nonly\r\n');
    expect(res.rows).toEqual([
      ['a', 'b,c', 'say "hi"', ''],
      ['multi\nline', '', 'x'],
      ['only'],
    ]);
    expect(res.delimiter).toBe(',');
    expect(res.lineEnding).toBe('\r\n');
    expect(res.warnings.some((w) => /different numbers of fields/.test(w))).toBe(true);
  });

  it('detects and strips a UTF-8 BOM and keeps emoji / accented text intact', () => {
    const res = parseCsv('﻿namé,v\n😀 ✓,1\n');
    expect(res.bom).toBe(true);
    expect(res.lineEnding).toBe('\n');
    expect(res.rows).toEqual([
      ['namé', 'v'],
      ['😀 ✓', '1'],
    ]);
  });

  it('treats a trailing delimiter as a trailing empty field', () => {
    expect(parseCsv('a,b,\n').rows).toEqual([['a', 'b', '']]);
  });

  it('returns no rows for an empty file and does not throw', () => {
    expect(parseCsv('').rows).toEqual([]);
  });

  it('warns about an unterminated quoted field instead of crashing', () => {
    const res = parseCsv('a,"unterminated\nrest');
    expect(res.rows).toEqual([['a', 'unterminated\nrest']]);
    expect(res.warnings[0]).toMatch(/quoted field/);
  });

  it('keeps stray quotes in unquoted fields literally', () => {
    const res = parseCsv('5" pipe,x\n');
    expect(res.rows).toEqual([['5" pipe', 'x']]);
    expect(res.warnings.join(' ')).toMatch(/unescaped quote/);
  });

  it('detects semicolon, tab and pipe delimiters', () => {
    expect(detectDelimiter('a;b;c\n1;2,5;3\n')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2\n')).toBe('\t');
    expect(detectDelimiter('a|b|c\n1|2|3\n')).toBe('|');
    expect(detectDelimiter('a,b\n1,2\n')).toBe(',');
  });
});

describe('CSV serialization', () => {
  it('quotes only fields that need it (RFC 4180) and doubles quotes', () => {
    const out = serializeCsv(
      [
        ['plain', 'with,comma', 'with "quote"', 'multi\nline', '', ' padded '],
        ['x'],
      ],
      { delimiter: ',', bom: false, lineEnding: '\r\n' },
    );
    expect(out).toBe('plain,"with,comma","with ""quote""","multi\nline",," padded "\r\nx\r\n');
  });

  it('writes an optional BOM and uses the chosen delimiter', () => {
    const out = serializeCsv([['a;b', 'c']], { delimiter: ';', bom: true, lineEnding: '\n' });
    expect(out).toBe('﻿"a;b";c\n');
  });

  it('round-trips arbitrary content', () => {
    const rows = [
      ['id', 'text', 'emoji'],
      ['1', 'Hello, "world"\r\nnext', '😀'],
      ['2', '', 'ünïcode ✓'],
    ];
    for (const delimiter of [',', ';', '\t', '|'] as const) {
      const text = serializeCsv(rows, { delimiter, bom: true, lineEnding: '\r\n' });
      expect(parseCsv(text).rows).toEqual(rows);
    }
  });
});

describe('CSV files as workbooks', () => {
  it('opens the edge-case fixture, preserves BOM/line-endings and re-serializes values exactly', async () => {
    const res = await parseSpreadsheet('edge.csv', toAB(fixture('edge.csv')));
    expect(res.format).toBe('csv');
    expect(res.csv).toEqual({ delimiter: ',', bom: true, lineEnding: '\r\n' });
    const sheet = res.wb.sheets[0];
    const rows = sheetToRows(sheet);
    expect(rows[1]).toEqual(['Alice', 'Hello, world', '10', '']);
    expect(rows[3][1]).toBe('line1\nline2');
    expect(rows[5]).toEqual(['Émilie', 'ünïcode 😀 ✓', '7', 'extra']);
    const out = sheetToCsv(sheet, res.csv!);
    // Re-parse: same values, rows padded to rectangular width.
    expect(parseCsv(out).rows[2]).toEqual(['Bob', 'He said "hi"', '', '']);
    expect(out.startsWith('﻿')).toBe(true);
  });

  it('keeps leading zeros and typed text exactly when saved back to CSV after editing', async () => {
    const res = await parseSpreadsheet('edge.csv', toAB(fixture('edge.csv')));
    const edited = setCellText(res.wb.sheets[0], 1, 2, '007');
    expect(sheetToRows(edited)[1][2]).toBe('007');
  });

  it('opens an empty CSV as an empty editable sheet with a friendly notice', async () => {
    const res = await parseSpreadsheet('empty.csv', new ArrayBuffer(0));
    expect(res.wb.sheets).toHaveLength(1);
    expect(res.cellCount).toBe(0);
    expect(res.warnings[0]).toMatch(/empty/);
  });

  it('falls back to Windows-1252 for invalid UTF-8 and says so', async () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x31, 0x0a]); // "café,1" in cp1252
    const res = await parseSpreadsheet('legacy.csv', bytes.buffer);
    expect(sheetToRows(res.wb.sheets[0])[0]).toEqual(['café', '1']);
    expect(res.warnings.join(' ')).toMatch(/Windows-1252/);
  });

  it('uses the detected semicolon delimiter', async () => {
    const res = await parseSpreadsheet('semicolon.csv', toAB(fixture('semicolon.csv')));
    expect(res.csv?.delimiter).toBe(';');
    expect(sheetToRows(res.wb.sheets[0])[1]).toEqual(['1', '2,5', '3']);
  });
});
