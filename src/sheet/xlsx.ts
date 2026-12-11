// .xlsx read/write via ExcelJS. Every imported cell keeps its full original ExcelJS style in
// `cell.x`; GridMark-managed attributes (bold/italic/underline/font color/fill/horizontal
// alignment/wrap) are derived into `cell.s` for display. On save we start from the original
// style and override only the managed attributes the user actually changed, so number
// formats, borders, fonts and theme colors survive a round trip.

import ExcelJS from 'exceljs';
import { unzipSync } from 'fflate';
import { DEFAULT_THEME, type ExcelColor, hexToArgb, parseThemeXml, resolveExcelColor } from './colors';
import {
  type Cell,
  type CellStyle,
  type CellValue,
  type HAlign,
  type Range,
  type Sheet,
  type SheetExt,
  type Workbook,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  newId,
  parseRangeA1,
  rangeToA1,
} from './model';

type XStyle = Record<string, unknown> & {
  font?: Record<string, unknown> & { color?: ExcelColor };
  fill?: Record<string, unknown> & { type?: string; pattern?: string; fgColor?: ExcelColor; bgColor?: ExcelColor };
  alignment?: Record<string, unknown>;
  numFmt?: string;
};

export const pxToChars = (px: number) => Math.max(0.5, Math.round(((px - 5) / 7) * 100) / 100);
export const charsToPx = (w: number) => Math.round(w * 7 + 5);
export const pxToPt = (px: number) => Math.round(px * 0.75 * 100) / 100;
export const ptToPx = (pt: number) => Math.round(pt / 0.75);

/** Managed style derived from an ExcelJS style object. */
export function deriveStyle(x: XStyle | undefined, theme: string[] = DEFAULT_THEME): CellStyle {
  const s: CellStyle = {};
  if (!x) return s;
  const font = x.font;
  if (font) {
    if (font.bold) s.bold = true;
    if (font.italic) s.italic = true;
    if (font.underline && font.underline !== 'none') s.underline = true;
    const color = resolveExcelColor(font.color, theme);
    // Pure black / theme "dark 1" is Excel's automatic text color — treat as default so it
    // stays readable in GridMark's dark theme.
    if (color && color !== '#000000' && !(font.color?.theme === 1 && !font.color.tint)) s.color = color;
  }
  const fill = x.fill;
  if (fill && fill.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
    const c = resolveExcelColor(fill.fgColor, theme) ?? (fill.pattern === 'solid' ? undefined : resolveExcelColor(fill.bgColor, theme));
    if (c) s.fill = c;
  }
  const al = x.alignment;
  if (al) {
    const h = al.horizontal;
    if (h === 'left' || h === 'center' || h === 'right') s.align = h as HAlign;
    else if (h === 'centerContinuous') s.align = 'center';
    if (al.wrapText) s.wrap = true;
  }
  return s;
}

function clean<T extends Record<string, unknown>>(o: T): T | undefined {
  const out = { ...o };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : undefined;
}

/** Build the ExcelJS style to write: original style + changed managed attributes. */
export function buildStyle(cell: Cell, theme: string[] = DEFAULT_THEME): XStyle | undefined {
  const x: XStyle = cell.x ? (JSON.parse(JSON.stringify(cell.x)) as XStyle) : {};
  const derived = deriveStyle(cell.x as XStyle | undefined, theme);
  const s = cell.s ?? {};
  const font = { ...(x.font ?? {}) } as NonNullable<XStyle['font']>;
  const alignment = { ...(x.alignment ?? {}) };
  let fontChanged = false;
  let alignChanged = false;

  if (!!s.bold !== !!derived.bold) {
    font.bold = s.bold ? true : undefined;
    fontChanged = true;
  }
  if (!!s.italic !== !!derived.italic) {
    font.italic = s.italic ? true : undefined;
    fontChanged = true;
  }
  if (!!s.underline !== !!derived.underline) {
    font.underline = s.underline ? true : undefined;
    fontChanged = true;
  }
  if ((s.color ?? '') !== (derived.color ?? '')) {
    font.color = s.color ? { argb: hexToArgb(s.color) } : undefined;
    fontChanged = true;
  }
  if ((s.fill ?? '') !== (derived.fill ?? '')) {
    if (s.fill) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hexToArgb(s.fill) } };
    else delete x.fill;
  }
  if ((s.align ?? '') !== (derived.align ?? '')) {
    alignment.horizontal = s.align;
    alignChanged = true;
  }
  if (!!s.wrap !== !!derived.wrap) {
    alignment.wrapText = s.wrap ? true : undefined;
    alignChanged = true;
  }
  if (fontChanged) {
    const f = clean(font);
    if (f) x.font = f;
    else delete x.font;
  }
  if (alignChanged) {
    const a = clean(alignment);
    if (a) x.alignment = a;
    else delete x.alignment;
  }
  return Object.keys(x).length ? x : undefined;
}

// ---------- read ----------

export interface ReadResult {
  wb: Workbook;
  warnings: string[];
}

const UNSUPPORTED_PARTS: [RegExp, string][] = [
  [/^xl\/charts\//, 'charts'],
  [/^xl\/drawings\//, 'images, shapes or other drawings'],
  [/^xl\/pivotTables\//, 'pivot tables'],
  [/vbaProject\.bin$/i, 'macros (VBA)'],
  [/^xl\/slicers?/, 'slicers'],
  [/^xl\/externalLinks\//, 'links to other workbooks'],
  [/^xl\/threadedComments\//, 'threaded comments (classic notes are kept)'],
  [/^xl\/tables\//, 'Excel table objects (the cell data is kept)'],
];

/** Inspect the zip without inflating everything: list parts and read the theme. */
export function inspectXlsxZip(bytes: Uint8Array): { theme: string[] | null; unsupported: string[] } {
  const names: string[] = [];
  let themeXml: string | null = null;
  try {
    const files = unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name);
        return f.name === 'xl/theme/theme1.xml';
      },
    });
    const t = files['xl/theme/theme1.xml'];
    if (t) themeXml = new TextDecoder().decode(t);
  } catch {
    return { theme: null, unsupported: [] };
  }
  const unsupported = new Set<string>();
  for (const n of names) for (const [re, label] of UNSUPPORTED_PARTS) if (re.test(n)) unsupported.add(label);
  return { theme: themeXml ? parseThemeXml(themeXml) : null, unsupported: [...unsupported] };
}

function richTextToString(rt: { text: string }[]): string {
  return rt.map((r) => r.text).join('');
}

type AnyValue = ExcelJS.CellValue;

function convertValue(value: AnyValue, warn: (k: string) => void): Pick<Cell, 'v' | 'f' | 'err' | 'link'> {
  if (value === null || value === undefined) return { v: null };
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return { v: value };
  if (value instanceof Date) return { v: value };
  const o = value as unknown as Record<string, unknown>;
  if ('error' in o) return { v: String(o.error), err: true };
  if ('richText' in o && Array.isArray(o.richText)) {
    if (o.richText.length > 1) warn('richtext');
    return { v: richTextToString(o.richText as { text: string }[]) };
  }
  if ('hyperlink' in o) {
    const text = o.text;
    const t = typeof text === 'object' && text && 'richText' in (text as object)
      ? richTextToString((text as { richText: { text: string }[] }).richText)
      : String(text ?? o.hyperlink ?? '');
    return { v: t, link: String(o.hyperlink ?? '') || undefined };
  }
  if ('formula' in o || 'sharedFormula' in o) {
    // handled by caller (needs cell.formula for shared-formula translation)
    return { v: null };
  }
  return { v: String(value) };
}

function convertResult(result: unknown): Pick<Cell, 'v' | 'err'> {
  if (result === undefined || result === null) return { v: null };
  if (typeof result === 'object' && result && 'error' in result) return { v: String((result as { error: string }).error), err: true };
  if (result instanceof Date || typeof result === 'number' || typeof result === 'string' || typeof result === 'boolean')
    return { v: result as CellValue };
  return { v: String(result) };
}

function cloneStyle(style: unknown): XStyle | undefined {
  if (!style || typeof style !== 'object') return undefined;
  const s = JSON.parse(JSON.stringify(style)) as XStyle;
  for (const k of Object.keys(s)) {
    const v = s[k];
    if (v === undefined || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0)) delete s[k];
  }
  return Object.keys(s).length ? s : undefined;
}

export async function readXlsx(buffer: ArrayBuffer): Promise<ReadResult> {
  const bytes = new Uint8Array(buffer);
  const { theme: parsedTheme, unsupported } = inspectXlsxZip(bytes);
  const theme = parsedTheme ?? DEFAULT_THEME;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer);

  const warnKinds = new Set<string>();
  const warn = (k: string) => warnKinds.add(k);
  const sheets: Sheet[] = [];

  for (const ws of book.worksheets) {
    const rows: Sheet['rows'] = [];
    let maxR = -1;
    let maxC = -1;
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.findRow(r);
      if (!row) continue;
      for (let c = 1; c <= row.cellCount; c++) {
        const xc = row.findCell(c);
        if (!xc) continue;
        if (xc.isMerged && xc.master !== xc) continue; // covered by a merge
        const raw = xc.value as AnyValue;
        let cell: Cell;
        if (raw && typeof raw === 'object' && ('formula' in raw || 'sharedFormula' in raw)) {
          const f = xc.formula;
          cell = { ...convertResult((raw as { result?: unknown }).result), f: f || undefined };
          if (!f) warn('formula-missing');
        } else {
          cell = convertValue(raw, warn) as Cell;
        }
        const x = cloneStyle(xc.style);
        if (x) {
          cell.x = x;
          const s = deriveStyle(x, theme);
          if (Object.keys(s).length) cell.s = s;
          if (xc.font?.color && 'theme' in (xc.font.color as object)) warn('theme');
        }
        const note = xc.note;
        if (note) cell.note = typeof note === 'string' ? note : richTextToString((note.texts ?? []) as { text: string }[]);
        if (cell.v === null && !cell.f && !cell.x && !cell.note) continue;
        (rows[r - 1] ??= [])[c - 1] = cell;
        if (r - 1 > maxR) maxR = r - 1;
        if (c - 1 > maxC) maxC = c - 1;
      }
    }

    const colWidths: Record<number, number> = {};
    const hiddenCols: number[] = [];
    const colCountGuess = Math.max(ws.columnCount, maxC + 1);
    for (let c = 1; c <= colCountGuess; c++) {
      const col = ws.getColumn(c);
      if (col.width) {
        const px = charsToPx(col.width);
        if (px !== DEFAULT_COL_WIDTH) colWidths[c - 1] = px;
      }
      if (col.hidden) hiddenCols.push(c - 1);
    }
    const rowHeights: Record<number, number> = {};
    const hiddenRows: number[] = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      if (row.height) {
        const px = ptToPx(row.height);
        if (px !== DEFAULT_ROW_HEIGHT && px !== 20) rowHeights[r - 1] = px;
      }
      if (row.hidden) hiddenRows.push(r - 1);
    });

    const model = ws.model as unknown as {
      merges?: string[];
      dataValidations?: Record<string, unknown>;
      conditionalFormattings?: unknown[];
      autoFilter?: unknown;
    };
    const merges = (model.merges ?? []).map((m) => parseRangeA1(m)).filter((m): m is Range => !!m);

    const ext: SheetExt = {
      state: ws.state && ws.state !== 'visible' ? ws.state : undefined,
      properties: JSON.parse(JSON.stringify(ws.properties ?? {})),
      views: JSON.parse(JSON.stringify(ws.views ?? [])),
      pageSetup: JSON.parse(JSON.stringify(ws.pageSetup ?? {})),
      headerFooter: JSON.parse(JSON.stringify(ws.headerFooter ?? {})),
      autoFilter: model.autoFilter ? JSON.parse(JSON.stringify(model.autoFilter)) : undefined,
      dataValidations:
        model.dataValidations && Object.keys(model.dataValidations).length
          ? JSON.parse(JSON.stringify(model.dataValidations))
          : undefined,
      conditionalFormattings: model.conditionalFormattings?.length
        ? JSON.parse(JSON.stringify(model.conditionalFormattings))
        : undefined,
      hiddenCols: hiddenCols.length ? hiddenCols : undefined,
      hiddenRows: hiddenRows.length ? hiddenRows : undefined,
    };
    if (ext.state) warn('hidden-sheet');

    sheets.push({
      id: newId('sheet'),
      name: ws.name,
      rows,
      rowCount: Math.max(maxR + 1 + 50, 100),
      colCount: Math.max(maxC + 1 + 4, 26),
      colWidths,
      rowHeights,
      merges,
      ext,
    });
  }

  if (!sheets.length) sheets.push({ id: newId('sheet'), name: 'Sheet1', rows: [], rowCount: 100, colCount: 26, colWidths: {}, rowHeights: {}, merges: [] });

  const warnings: string[] = [];
  if (unsupported.length)
    warnings.push(
      `This workbook contains ${unsupported.join(', ')}. GridMark cannot display or keep these; they will be missing from files GridMark saves.`,
    );
  if (warnKinds.has('richtext'))
    warnings.push('Some cells use mixed formatting inside one cell (rich text). Their text is kept, but run-level formatting is flattened to the cell’s style.');
  if (warnKinds.has('hidden-sheet')) warnings.push('Some sheets are hidden in Excel. GridMark shows them and keeps them hidden when saving.');
  if (warnKinds.has('formula-missing')) warnings.push('Some formula cells could not be read; their cached values are shown.');

  let definedNames: unknown;
  try {
    const dn = book.definedNames.model as unknown[];
    if (dn?.length) definedNames = JSON.parse(JSON.stringify(dn));
  } catch {
    /* ignore */
  }
  return { wb: { sheets, meta: { themeColors: theme, definedNames } }, warnings };
}

// ---------- write ----------

const NUMERIC_RE = /^[-+]?(?:0|[1-9]\d{0,14})(?:\.\d+)?(?:[eE][-+]?\d{1,3})?$/;

/** Value written for a cell. Text typed by the user that looks numeric becomes a number. */
export function excelValue(cell: Cell): ExcelJS.CellValue {
  if (cell.f) {
    let result: unknown = cell.v ?? undefined;
    if (cell.err && typeof cell.v === 'string') result = { error: cell.v };
    return { formula: cell.f, result } as ExcelJS.CellFormulaValue;
  }
  if (cell.err && typeof cell.v === 'string') return { error: cell.v } as unknown as ExcelJS.CellErrorValue;
  let v: CellValue = cell.v;
  if (cell.u && typeof v === 'string' && NUMERIC_RE.test(v.trim()) && (cell.x?.numFmt ?? '') !== '@') {
    const n = Number(v.trim());
    if (Number.isFinite(n) && String(n).length <= 17) v = n;
  }
  if (cell.link && v !== null) return { text: String(v), hyperlink: cell.link } as ExcelJS.CellHyperlinkValue;
  return v as ExcelJS.CellValue;
}

export interface WriteResult {
  buffer: ArrayBuffer;
  warnings: string[];
}

export async function writeXlsx(wb: Workbook): Promise<WriteResult> {
  const theme = wb.meta?.themeColors ?? DEFAULT_THEME;
  const book = new ExcelJS.Workbook();
  book.creator = 'GridMark';
  book.created = new Date();
  // Cached formula results may be stale after edits — ask Excel to recalculate on open.
  book.calcProperties = { fullCalcOnLoad: true };
  const warnings: string[] = [];
  const droppedOnStructural: string[] = [];

  for (const sheet of wb.sheets) {
    const ext = sheet.ext ?? {};
    const ws = book.addWorksheet(sheet.name, {
      properties: (ext.properties as Partial<ExcelJS.WorksheetProperties>) ?? undefined,
      views: (ext.views as Partial<ExcelJS.WorksheetView>[]) ?? undefined,
      pageSetup: (ext.pageSetup as Partial<ExcelJS.PageSetup>) ?? undefined,
      headerFooter: (ext.headerFooter as Partial<ExcelJS.HeaderFooter>) ?? undefined,
      state: (ext.state as ExcelJS.WorksheetState) ?? 'visible',
    });

    for (const [k, px] of Object.entries(sheet.colWidths)) ws.getColumn(Number(k) + 1).width = pxToChars(px);
    for (const c of ext.hiddenCols ?? []) ws.getColumn(c + 1).hidden = true;

    sheet.rows.forEach((row, r) => {
      if (!row) return;
      const xr = ws.getRow(r + 1);
      row.forEach((cell, c) => {
        if (!cell) return;
        const xc = xr.getCell(c + 1);
        xc.value = excelValue(cell);
        const style = buildStyle(cell, theme);
        if (style) {
          if (style.numFmt) xc.numFmt = style.numFmt;
          if (style.font) xc.font = style.font as Partial<ExcelJS.Font>;
          if (style.fill) xc.fill = style.fill as unknown as ExcelJS.Fill;
          if (style.alignment) xc.alignment = style.alignment as Partial<ExcelJS.Alignment>;
          if (style.border) xc.border = style.border as Partial<ExcelJS.Borders>;
          if (style.protection) xc.protection = style.protection as Partial<ExcelJS.Protection>;
        }
        if (cell.note) xc.note = cell.note;
      });
    });
    for (const [k, px] of Object.entries(sheet.rowHeights)) ws.getRow(Number(k) + 1).height = pxToPt(px);
    for (const r of ext.hiddenRows ?? []) ws.getRow(r + 1).hidden = true;

    for (const m of sheet.merges) {
      try {
        ws.mergeCells(rangeToA1(m));
      } catch {
        warnings.push(`A merged range (${rangeToA1(m)}) on “${sheet.name}” overlapped another merge and was skipped.`);
      }
    }

    if (sheet.structural && (ext.autoFilter || ext.dataValidations || ext.conditionalFormattings)) {
      droppedOnStructural.push(sheet.name);
    } else {
      if (ext.autoFilter) ws.autoFilter = ext.autoFilter as ExcelJS.AutoFilter;
      if (ext.dataValidations) (ws as unknown as { dataValidations: { model: unknown } }).dataValidations.model = ext.dataValidations;
      if (ext.conditionalFormattings)
        (ws as unknown as { conditionalFormattings: unknown[] }).conditionalFormattings = ext.conditionalFormattings;
    }
  }
  if (wb.meta?.definedNames) {
    try {
      (book.definedNames as unknown as { model: unknown }).model = wb.meta.definedNames;
    } catch {
      warnings.push('Named ranges could not be written.');
    }
  }
  if (droppedOnStructural.length)
    warnings.push(
      `Filters, data validation and conditional formatting on ${droppedOnStructural.map((n) => `“${n}”`).join(', ')} were not saved because rows/columns were inserted or deleted and their ranges could not be adjusted.`,
    );
  const out = await book.xlsx.writeBuffer();
  const u8 = out instanceof Uint8Array ? out : new Uint8Array(out as ArrayBuffer);
  const buffer = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
  return { buffer, warnings };
}
