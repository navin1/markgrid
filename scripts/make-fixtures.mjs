// Generates test fixtures (xlsx/csv/md) into tests/fixtures. The legacy .xls fixture is made by
// scripts/make-xls-fixture.py (xlwt) because JS libraries can't write BIFF8 formulas.
import ExcelJS from 'exceljs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../tests/fixtures');
mkdirSync(dir, { recursive: true });

// ---- styled.xlsx: multiple sheets, styles, formulas with cached values, merges, number formats
const wb = new ExcelJS.Workbook();
const s1 = wb.addWorksheet('Sales', { properties: { tabColor: { argb: 'FF2563EB' } }, views: [{ state: 'frozen', ySplit: 1 }] });
s1.columns = [{ width: 18 }, { width: 12 }, { width: 12 }, { width: 14 }];
s1.addRow(['Region', 'Q1', 'Q2', 'Total']);
s1.addRow(['North', 100, 150, { formula: 'B2+C2', result: 250 }]);
s1.addRow(['South', 80, 120.5, { formula: 'B3+C3', result: 200.5 }]);
s1.addRow(['Grand total', { formula: 'SUM(B2:B3)', result: 180 }, { formula: 'SUM(C2:C3)', result: 270.5 }, { formula: 'SUM(D2:D3)', result: 450.5 }]);
s1.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
for (const c of ['A1', 'B1', 'C1', 'D1']) s1.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
s1.getCell('A2').font = { italic: true, color: { argb: 'FFC00000' } };
s1.getCell('B2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF59D' } };
s1.getCell('C3').alignment = { horizontal: 'center', wrapText: true };
s1.getCell('A4').font = { underline: true, bold: true, name: 'Georgia', size: 13 };
s1.getCell('D4').numFmt = '#,##0.00';
s1.getCell('D4').border = { top: { style: 'thin' }, bottom: { style: 'double' } };
s1.getCell('A3').font = { color: { theme: 5 } }; // accent2 theme color
s1.getRow(1).height = 24;
s1.addRow([]);
s1.addRow(['Merged A6:C6']);
s1.mergeCells('A6:C6');
s1.getCell('A7').value = { text: 'Docs', hyperlink: 'https://example.com/' };
s1.getCell('A8').value = { richText: [{ text: 'Rich ', font: { bold: true } }, { text: 'text' }] };
s1.getCell('B8').value = { error: '#N/A' };
s1.getCell('C8').value = new Date(Date.UTC(2024, 2, 31));
s1.getCell('C8').numFmt = 'yyyy-mm-dd';

const s2 = wb.addWorksheet('Notes & Data');
s2.addRow(['Name', 'Value']);
s2.addRow(['alpha', 1]);
s2.addRow(['β “quoted”, comma', 2]);
s2.addRow(['emoji 😀', { formula: "'Notes & Data'!B2+Sales!B2", result: 101 }]);
s2.addRow(['no cache', { formula: 'B2*10' }]);
s2.getCell('A1').font = { bold: true };

const s3 = wb.addWorksheet('Empty');
void s3;

await wb.xlsx.writeFile(resolve(dir, 'styled.xlsx'));

// ---- csv edge cases (CRLF, quoted commas/newlines/quotes, empty cells, uneven rows, trailing delimiter, UTF-8)
const csv =
  'name,notes,amount\r\n' +
  'Alice,"Hello, world",10\r\n' +
  'Bob,"He said ""hi""",\r\n' +
  '"Carol","line1\nline2",3.5\r\n' +
  'Dan,,\r\n' +
  'Émilie,ünïcode 😀 ✓,7,extra\r\n' +
  'Short\r\n' +
  'Trail,x,1,\r\n';
writeFileSync(resolve(dir, 'edge.csv'), '﻿' + csv, 'utf8');
writeFileSync(resolve(dir, 'semicolon.csv'), 'a;b;c\n1;2,5;3\n"x;y";z;\n', 'utf8');
writeFileSync(resolve(dir, 'empty.csv'), '', 'utf8');

// ---- markdown
const md = `---
title: Sample
---

# GridMark sample

Some **bold**, *italic*, ~~struck~~, \`inline code\` and a [link](https://example.com "Example").

<span style="color: #c00000">Red text</span> and <span style="background-color: #fff59d">highlighted text</span>.

## Lists

- one
- two
  - nested

1. first
2. second

- [ ] todo
- [x] done

> A quote
> over two lines

\`\`\`js
const x = 1; // code
\`\`\`

| Left | Center | Right |
| :--- | :----: | ----: |
| a    | b      | c     |

---

Final paragraph.
`;
writeFileSync(resolve(dir, 'sample.md'), md, 'utf8');
writeFileSync(resolve(dir, 'unsafe.md'), `# Unsafe\n\n<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n\n[click](javascript:alert(3))\n\n<span style="color:red; position:fixed; background-image:url(https://evil.test/x)">styled</span>\n\n<iframe src="https://evil.test"></iframe>\n`, 'utf8');
writeFileSync(resolve(dir, 'empty.md'), '', 'utf8');
writeFileSync(resolve(dir, 'broken.xlsx'), 'this is not a zip file', 'utf8');
writeFileSync(resolve(dir, 'notes.txt'), 'unsupported', 'utf8');
console.log('fixtures written to', dir);
