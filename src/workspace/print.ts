// PDF export via the browser's print dialog. GridMark prepares a dedicated, light print
// layout in #print-root, sets @page orientation, then calls window.print(); the user picks
// "Save as PDF" as the destination. Nothing is written to disk by GridMark itself.

import { DOCUMENT_CSS, HLJS_CSS } from '../markdown/export';
import { isLoadableImageSrc } from '../markdown/extensions';
import { renderMarkdown } from '../markdown/parse';
import { luminance } from '../sheet/colors';
import { type Sheet, colLabel, colWidth, displayValue, rowHeight, usedRange } from '../sheet/model';

export type Orientation = 'portrait' | 'landscape';

export interface SheetPrintOptions {
  orientation: Orientation;
  fitToWidth: boolean;
  gridlines: boolean;
  headings: boolean;
}

export interface MarkdownPrintOptions {
  orientation: Orientation;
  /** Print with the app's dark colors instead of the default light document style. */
  darkBackground: boolean;
}

const PAGE_MARGIN_MM = 12;
/** Printable width (px at 96dpi) — uses the narrower of A4 and US Letter so both fit. */
export function printableWidthPx(o: Orientation): number {
  const pageMm = o === 'portrait' ? Math.min(210, 215.9) : Math.min(297, 279.4);
  return Math.floor(((pageMm - 2 * PAGE_MARGIN_MM) * 96) / 25.4);
}

function root(): HTMLElement {
  let el = document.getElementById('print-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'print-root';
    document.body.appendChild(el);
  }
  return el;
}

function setPageStyle(css: string) {
  let style = document.getElementById('print-page-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page-style';
    document.head.appendChild(style);
  }
  style.textContent = css;
}

function cleanup() {
  const el = document.getElementById('print-root');
  if (el) el.replaceChildren();
  document.body.classList.remove('gm-printing');
  setPageStyle('');
}

function runPrint(): void {
  document.body.classList.add('gm-printing');
  const done = () => {
    window.removeEventListener('afterprint', done);
    cleanup();
  };
  window.addEventListener('afterprint', done);
  // Let layout settle (images, fonts) before opening the dialog.
  requestAnimationFrame(() => {
    try {
      window.print();
    } finally {
      // Chrome's print() blocks until the dialog closes; afterprint also fires. Clean up either way.
      setTimeout(done, 0);
    }
  });
}

export function prepareMarkdownPrint(markdown: string, opts: MarkdownPrintOptions): HTMLElement {
  const { html } = renderMarkdown(markdown, { highlight: true });
  const el = root();
  el.className = opts.darkBackground ? 'print-md print-dark' : 'print-md';
  const style = document.createElement('style');
  style.textContent = DOCUMENT_CSS + HLJS_CSS;
  const main = document.createElement('main');
  main.className = 'gm-doc';
  // `html` is sanitized by DOMPurify (see sanitize.ts)
  main.innerHTML = html;
  for (const img of Array.from(main.querySelectorAll('img'))) {
    if (!isLoadableImageSrc(img.getAttribute('src'))) {
      const span = document.createElement('span');
      span.className = 'gm-img-missing';
      span.textContent = `🖼 ${img.getAttribute('alt') || img.getAttribute('src') || 'image'}`;
      img.replaceWith(span);
    }
  }
  el.replaceChildren(style, main);
  setPageStyle(`@page { size: ${opts.orientation}; margin: ${PAGE_MARGIN_MM}mm; }`);
  return el;
}

export function printMarkdown(markdown: string, opts: MarkdownPrintOptions): void {
  prepareMarkdownPrint(markdown, opts);
  runPrint();
}

function sheetTable(sheet: Sheet, opts: SheetPrintOptions): HTMLElement {
  const section = document.createElement('section');
  section.className = 'print-sheet';
  const h = document.createElement('h2');
  h.textContent = sheet.name;
  section.appendChild(h);
  const used = usedRange(sheet);
  if (!used) {
    const p = document.createElement('p');
    p.textContent = '(empty sheet)';
    section.appendChild(p);
    return section;
  }
  const r1 = used.r1;
  const c1 = used.c1;
  const hiddenCols = new Set(sheet.ext?.hiddenCols ?? []);
  const hiddenRows = new Set(sheet.ext?.hiddenRows ?? []);
  const cols: number[] = [];
  for (let c = 0; c <= c1; c++) if (!hiddenCols.has(c)) cols.push(c);

  const table = document.createElement('table');
  table.className = `print-grid${opts.gridlines ? ' gridlines' : ''}`;
  const colgroup = document.createElement('colgroup');
  let totalWidth = 0;
  if (opts.headings) {
    const col = document.createElement('col');
    col.style.width = '40px';
    colgroup.appendChild(col);
    totalWidth += 40;
  }
  for (const c of cols) {
    const col = document.createElement('col');
    const w = colWidth(sheet, c);
    col.style.width = `${w}px`;
    totalWidth += w;
    colgroup.appendChild(col);
  }
  table.appendChild(colgroup);
  table.style.width = `${totalWidth}px`;

  if (opts.headings) {
    const thead = document.createElement('thead');
    const tr = document.createElement('tr');
    tr.appendChild(document.createElement('th'));
    for (const c of cols) {
      const th = document.createElement('th');
      th.textContent = colLabel(c);
      tr.appendChild(th);
    }
    thead.appendChild(tr);
    table.appendChild(thead);
  }

  // merges: master → span, covered cells skipped
  const covered = new Set<string>();
  const spans = new Map<string, { rs: number; cs: number }>();
  for (const m of sheet.merges) {
    spans.set(`${m.r0},${m.c0}`, { rs: m.r1 - m.r0 + 1, cs: cols.filter((c) => c >= m.c0 && c <= m.c1).length });
    for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered.add(`${r},${c}`);
  }

  const tbody = document.createElement('tbody');
  for (let r = 0; r <= r1; r++) {
    if (hiddenRows.has(r)) continue;
    const tr = document.createElement('tr');
    tr.style.height = `${rowHeight(sheet, r)}px`;
    if (opts.headings) {
      const th = document.createElement('th');
      th.textContent = String(r + 1);
      tr.appendChild(th);
    }
    for (const c of cols) {
      if (covered.has(`${r},${c}`)) continue;
      const td = document.createElement('td');
      const cell = sheet.rows[r]?.[c];
      const span = spans.get(`${r},${c}`);
      if (span) {
        td.rowSpan = span.rs;
        td.colSpan = Math.max(1, span.cs);
      }
      if (cell) {
        td.textContent = displayValue(cell);
        const s = cell.s;
        if (s) {
          if (s.bold) td.style.fontWeight = '700';
          if (s.italic) td.style.fontStyle = 'italic';
          if (s.underline) td.style.textDecoration = 'underline';
          if (s.fill) td.style.backgroundColor = s.fill;
          if (s.color) td.style.color = s.color;
          else if (s.fill && luminance(s.fill) < 0.35) td.style.color = '#ffffff';
          if (s.align) td.style.textAlign = s.align;
          if (s.wrap) td.classList.add('wrap');
        }
        if (typeof cell.v === 'number' && !s?.align) td.style.textAlign = 'right';
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  const wrap = document.createElement('div');
  wrap.className = 'print-grid-wrap';
  if (opts.fitToWidth) {
    const avail = printableWidthPx(opts.orientation);
    const zoom = Math.min(1, avail / totalWidth);
    if (zoom < 1) wrap.style.zoom = String(Math.max(0.2, Math.round(zoom * 1000) / 1000));
    wrap.dataset.zoom = String(zoom);
  }
  wrap.appendChild(table);
  section.appendChild(wrap);
  return section;
}

export const PRINT_GRID_CSS = `
  .print-sheet { font: 11px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #111; }
  .print-sheet + .print-sheet { break-before: page; page-break-before: always; }
  .print-sheet h2 { font-size: 14px; margin: 0 0 8px; }
  table.print-grid { border-collapse: collapse; table-layout: fixed; }
  table.print-grid td, table.print-grid th { padding: 2px 4px; overflow: hidden; white-space: nowrap; text-overflow: clip; vertical-align: bottom; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table.print-grid td.wrap { white-space: pre-wrap; word-break: break-word; vertical-align: top; }
  table.print-grid.gridlines td, table.print-grid.gridlines th { border: 1px solid #c4c9d0; }
  table.print-grid th { background: #eef1f4; font-weight: 600; text-align: center; color: #333; }
  table.print-grid thead { display: table-header-group; }
  table.print-grid tr { break-inside: avoid; page-break-inside: avoid; }
`;

export function prepareSheetPrint(sheets: Sheet[], opts: SheetPrintOptions): HTMLElement {
  const el = root();
  el.className = 'print-sheets';
  const style = document.createElement('style');
  style.textContent = PRINT_GRID_CSS;
  el.replaceChildren(style, ...sheets.map((s) => sheetTable(s, opts)));
  setPageStyle(`@page { size: ${opts.orientation}; margin: ${PAGE_MARGIN_MM}mm; }`);
  return el;
}

export function printSheets(sheets: Sheet[], opts: SheetPrintOptions): void {
  prepareSheetPrint(sheets, opts);
  runPrint();
}
