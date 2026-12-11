import { createElement as h } from 'react';
import { buildStandaloneHtml, documentTitle } from '../markdown/export';
import { renderMarkdown } from '../markdown/parse';
import { type Delimiter, DELIMITER_LABELS } from '../sheet/csv';
import { sheetToCsv } from '../sheet/rows';
import { type Workbook, countWorkbookCells, sheetHasFormatting } from '../sheet/model';
import { parseSpreadsheetAsync, writeXlsxAsync } from '../sheet/client';
import { KINDS, type SaveOutcome, saveBlob, withExtension } from '../io/save';
import { extensionFromPath, fileNameFromUrl, originPattern, validateOpenUrl } from '../io/url-validate';
import { SUPPORTED_EXTENSIONS } from '../shared/launch';
import { confirmDialog, openDialog } from './dialogs';
import { printMarkdown, printSheets } from './print';
import { mdFlush } from './registry';
import {
  type Doc,
  type MarkdownDoc,
  type SheetDoc,
  getState,
  isDirty,
  newMarkdownDoc,
  newSheetDoc,
  uniqueUntitled,
} from './store';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_CELLS = 250_000;

const status = (text: string, kind: 'info' | 'success' | 'error' | 'warning' = 'info') => getState().setStatus(text, kind);

function errorMessage(e: unknown): string {
  return (e as Error)?.message || String(e);
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- create ----------

export function newMarkdown(): void {
  const doc = newMarkdownDoc({ name: uniqueUntitled('Untitled', 'md') });
  getState().addDoc(doc);
  status(`Created ${doc.name}`);
}

export function newSpreadsheet(): void {
  const doc = newSheetDoc({ name: uniqueUntitled('Untitled', 'xlsx') });
  getState().addDoc(doc);
  status(`Created ${doc.name}`);
}

// ---------- open ----------

const MD_EXTS = ['md', 'markdown'];

function decodeMarkdown(bytes: Uint8Array): { text: string; bom: boolean; lineEnding: '\n' | '\r\n'; warning?: string } {
  let text: string;
  let warning: string | undefined;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
    warning = 'The file is not valid UTF-8; it was read as Windows-1252 (Western). Saving writes UTF-8.';
  }
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const lineEnding = /\r\n/.test(text) ? '\r\n' : '\n';
  return { text: text.replace(/\r\n?/g, '\n'), bom, lineEnding, warning };
}

function markdownWarnings(markdown: string): string[] {
  const { removed } = renderMarkdown(markdown);
  if (!removed.length) return [];
  return [
    `This document contains HTML GridMark does not render for safety (${removed.slice(0, 6).join(', ')}${removed.length > 6 ? ', …' : ''}). It is never executed. Unedited blocks keep their original text when saving, but blocks you edit in the visual editor lose it — use Raw mode to edit those parts.`,
  ];
}

/** Open a file's bytes as a document. */
export async function openBytes(name: string, buffer: ArrayBuffer, handle: FileSystemFileHandle | null = null): Promise<Doc | null> {
  const ext = extensionFromPath(name);
  if (!ext || !SUPPORTED_EXTENSIONS.includes(ext)) {
    status(`“${name}” is not supported. GridMark opens .md, .csv, .xls and .xlsx files.`, 'error');
    await openDialog({
      title: 'Unsupported file',
      body: `“${name}” can’t be opened. GridMark opens Markdown (.md), CSV (.csv) and Excel (.xls, .xlsx) files.`,
      buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }],
    });
    return null;
  }
  if (buffer.byteLength > MAX_FILE_BYTES) {
    const ok = await confirmDialog(
      'Large file',
      `“${name}” is ${formatBytes(buffer.byteLength)}, above the recommended 25 MB. Opening it may be slow and use a lot of memory. Continue?`,
      'Open anyway',
    );
    if (!ok) {
      status('Opening cancelled.');
      return null;
    }
  }
  const s = getState();
  if (MD_EXTS.includes(ext)) {
    const { text, bom, lineEnding, warning } = decodeMarkdown(new Uint8Array(buffer));
    const warnings = [...(warning ? [warning] : []), ...markdownWarnings(text)];
    if (!text.trim()) warnings.unshift('The file is empty. Start typing to add content.');
    const doc = newMarkdownDoc({ name, handle, markdown: text, saved: text, bom, lineEnding, warnings });
    s.addDoc(doc);
    status(`Opened ${name}`, 'success');
    return doc;
  }
  s.setBusy(`Reading ${name}…`);
  try {
    const res = await parseSpreadsheetAsync(name, buffer);
    const warnings = [...res.warnings];
    if (res.cellCount > MAX_CELLS)
      warnings.unshift(
        `Large spreadsheet: ${res.cellCount.toLocaleString()} cells (recommended maximum 250,000). Scrolling, searching, saving and printing may be slow.`,
      );
    const doc = newSheetDoc({
      name,
      handle: res.format === 'xls' ? null : handle,
      wb: res.wb,
      format: res.format,
      csv: res.csv ?? { delimiter: ',', bom: false, lineEnding: '\r\n' },
      warnings,
    });
    s.addDoc(doc);
    status(`Opened ${name}${res.cellCount > MAX_CELLS ? ' (large file)' : ''}`, res.cellCount > MAX_CELLS ? 'warning' : 'success');
    return doc;
  } catch (e) {
    const msg = errorMessage(e);
    status(msg, 'error');
    await openDialog({ title: 'Could not open file', body: msg, buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }], testId: 'error-dialog' });
    return null;
  } finally {
    s.setBusy(null);
  }
}

export async function openFiles(entries: { file: File; handle?: FileSystemFileHandle | null }[]): Promise<void> {
  for (const { file, handle } of entries) {
    try {
      const buf = await file.arrayBuffer();
      await openBytes(file.name, buf, handle ?? null);
    } catch (e) {
      status(`Could not read “${file.name}”: ${errorMessage(e)}`, 'error');
    }
  }
}

export const OPEN_TYPES = [
  {
    description: 'Markdown, CSV and Excel files',
    accept: {
      'text/markdown': ['.md', '.markdown'],
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
  },
];

/** Opens the system file picker. Falls back to the hidden <input type=file>. */
export async function pickFiles(fallbackInput: HTMLInputElement | null): Promise<void> {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, types: OPEN_TYPES });
      const entries = await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
      await openFiles(entries);
      return;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return;
      // fall through to the input element
    }
  }
  fallbackInput?.click();
}

export async function openDroppedItems(dt: DataTransfer): Promise<void> {
  const entries: { file: File; handle?: FileSystemFileHandle | null }[] = [];
  const items = Array.from(dt.items ?? []).filter((i) => i.kind === 'file');
  if (items.length && items[0].getAsFileSystemHandle) {
    // Handles must be requested synchronously within the drop event.
    const pendingHandles = items.map((i) => i.getAsFileSystemHandle!());
    const files = items.map((i) => i.getAsFile());
    const handles = await Promise.all(pendingHandles.map((p) => p.catch(() => null)));
    handles.forEach((hd, i) => {
      const file = files[i];
      if (file) entries.push({ file, handle: hd && hd.kind === 'file' ? (hd as FileSystemFileHandle) : null });
    });
  } else {
    for (const f of Array.from(dt.files)) entries.push({ file: f });
  }
  if (!entries.length) {
    status('Nothing to open — drop .md, .csv, .xls or .xlsx files.', 'warning');
    return;
  }
  await openFiles(entries);
}

// ---------- URL ----------

export function fileAccessAllowed(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      chrome.extension.isAllowedFileSchemeAccess((allowed) => resolve(allowed));
    } catch {
      resolve(false);
    }
  });
}

/** Ask for the URL (prefilled), request narrow host permission, fetch and open. */
export async function openUrlFlow(prefill = ''): Promise<void> {
  const r = await openDialog({
    title: 'Open from URL',
    testId: 'url-dialog',
    body: h(
      'div',
      null,
      h('p', null, 'GridMark downloads the file directly from its site. Chrome will ask you to allow access to that site only; you can remove it later in the extension’s Details page.'),
      h('p', { className: 'gm-help' }, 'Local file:// URLs also require “Allow access to file URLs” for GridMark in chrome://extensions. Without it, use Open File or drag the file here.'),
    ),
    fields: [{ type: 'url', name: 'url', label: 'File URL (.md, .csv, .xls, .xlsx)', placeholder: 'https://example.com/report.xlsx' }],
    values: { url: prefill },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Allow & open', value: 'ok', variant: 'primary' },
    ],
    validate: (_b, v) => {
      const res = validateOpenUrl(String(v.url ?? ''));
      return res.ok ? null : res.error;
    },
  });
  if (r.button !== 'ok') return;
  const check = validateOpenUrl(String(r.values.url));
  if (!check.ok) return;
  await openUrl(check.url);
}

export async function openUrl(url: URL): Promise<void> {
  const pattern = originPattern(url);
  let granted: boolean;
  try {
    granted = await chrome.permissions.request({ origins: [pattern] });
  } catch (e) {
    status(`Permission request failed: ${errorMessage(e)}`, 'error');
    return;
  }
  if (!granted) {
    status(`Access to ${url.protocol === 'file:' ? 'local files' : url.hostname} was not granted, so the file was not downloaded.`, 'warning');
    return;
  }
  if (url.protocol === 'file:' && !(await fileAccessAllowed())) {
    await openDialog({
      title: 'Allow access to file URLs',
      testId: 'file-access-dialog',
      body: h(
        'div',
        null,
        h('p', null, 'Chrome blocks extensions from reading local files unless you turn on “Allow access to file URLs”:'),
        h('ol', null, h('li', null, 'Open chrome://extensions (edge://extensions in Edge).'), h('li', null, 'Find GridMark and click “Details”.'), h('li', null, 'Turn on “Allow access to file URLs”, then try again.')),
        h('p', null, 'Or simply use Open File or drag the file into this window — that works without any setting.'),
      ),
      buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }],
    });
    return;
  }
  const s = getState();
  s.setBusy(`Downloading ${url.href}…`);
  try {
    const res = await fetch(url.href, { credentials: 'omit', redirect: 'follow', cache: 'no-store' });
    if (!res.ok) throw new Error(`The server responded ${res.status} ${res.statusText}`.trim());
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_FILE_BYTES) {
      s.setBusy(null);
      const ok = await confirmDialog('Large download', `This file is ${formatBytes(len)} (recommended maximum 25 MB). Download and open it anyway?`, 'Download');
      if (!ok) return;
      s.setBusy(`Downloading ${url.href}…`);
    }
    const buf = await res.arrayBuffer();
    const name = fileNameFromUrl(new URL(res.url || url.href), res.headers.get('content-disposition'), res.headers.get('content-type'));
    s.setBusy(null);
    await openBytes(name, buf, null);
  } catch (e) {
    s.setBusy(null);
    const msg = `Could not download the file: ${errorMessage(e)}. The site may block downloads by extensions, need you to sign in, or be unreachable. Download it with Chrome and drop it here instead.`;
    status(msg, 'error');
    await openDialog({ title: 'Download failed', body: msg, buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }], testId: 'error-dialog' });
  } finally {
    s.setBusy(null);
  }
}

// ---------- save ----------

function currentDoc(id: string): Doc | undefined {
  return getState().docs.find((d) => d.id === id);
}

function markdownBlob(d: MarkdownDoc): Blob {
  let text = d.markdown;
  if (d.lineEnding === '\r\n') text = text.replace(/\n/g, '\r\n');
  return new Blob([(d.bom ? '﻿' : '') + text], { type: 'text/markdown;charset=utf-8' });
}

function csvBlob(wb: Workbook, active: number, opts: { delimiter: Delimiter; bom: boolean; lineEnding: '\n' | '\r\n' }): Blob {
  const text = sheetToCsv(wb.sheets[active], opts);
  return new Blob([text], { type: 'text/csv;charset=utf-8' });
}

async function xlsxBlob(wb: Workbook): Promise<{ blob: Blob; warnings: string[] }> {
  const { buffer, warnings } = await writeXlsxAsync(wb);
  return { blob: new Blob([buffer], { type: KINDS.xlsx.mime }), warnings };
}

/** Fields to update on the document after a successful save. */
function savedPatch(out: SaveOutcome): { name?: string; handle?: FileSystemFileHandle | null } {
  if (out.status === 'saved') return { handle: out.handle, name: out.name };
  if (out.status === 'downloaded') return { name: out.name };
  return {};
}

function reportOutcome(outcome: SaveOutcome, verb: 'Saved' | 'Exported'): boolean {
  if (outcome.status === 'cancelled') {
    status(`${verb === 'Saved' ? 'Save' : 'Export'} cancelled.`);
    return false;
  }
  if (outcome.status === 'downloaded') {
    status(`Download started: ${outcome.name}. Check your browser’s downloads to confirm it finished.`, 'success');
    return true;
  }
  status(`${verb} ${outcome.name}`, 'success');
  return true;
}

/** Save (Ctrl/Cmd+S) or Save As. Returns true if the document was written or downloaded. */
export async function saveDoc(id: string, saveAs = false): Promise<boolean> {
  mdFlush.get(id)?.();
  const doc = currentDoc(id);
  if (!doc) return false;
  const s = getState();
  try {
    if (doc.kind === 'markdown') {
      const handle = !saveAs && doc.handle && /\.(md|markdown)$/i.test(doc.handle.name) ? doc.handle : null;
      const out = await saveBlob(markdownBlob(doc), { kind: KINDS.md, suggestedName: doc.name, handle });
      if (!reportOutcome(out, 'Saved')) return false;
      s.markSaved(id, savedPatch(out));
      return true;
    }
    return await saveSheetDoc(doc, saveAs);
  } catch (e) {
    status(`Save failed: ${errorMessage(e)}`, 'error');
    await openDialog({ title: 'Save failed', body: `The file was not saved: ${errorMessage(e)}`, buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }], testId: 'error-dialog' });
    return false;
  }
}

async function saveSheetDoc(doc: SheetDoc, saveAs: boolean): Promise<boolean> {
  const s = getState();
  const wb = doc.history.present;
  if (doc.format === 'csv' && !saveAs) {
    const formatted = wb.sheets.some(sheetHasFormatting);
    const multi = wb.sheets.length > 1;
    if (formatted || multi) {
      const r = await openDialog({
        title: 'CSV can’t store formatting',
        testId: 'csv-warning-dialog',
        body: h(
          'div',
          null,
          h('p', null, `CSV files hold plain values only. ${formatted ? 'Colors, bold/italic, alignment, sizes and other formatting will not be saved. ' : ''}${multi ? `Only the active sheet “${wb.sheets[doc.active].name}” will be saved; other sheets will not. ` : ''}`),
          h('p', null, 'To keep everything, export as .xlsx (or .pdf for a printable copy).'),
        ),
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: 'Export as .xlsx', value: 'xlsx' },
          { label: 'Export as PDF', value: 'pdf' },
          { label: 'Save CSV (values only)', value: 'csv', variant: 'primary' },
        ],
      });
      if (r.button === 'xlsx') return exportDoc(doc.id, 'xlsx');
      if (r.button === 'pdf') return exportDoc(doc.id, 'pdf');
      if (r.button !== 'csv') {
        status('Save cancelled.');
        return false;
      }
    }
    const handle = doc.handle && /\.csv$/i.test(doc.handle.name) ? doc.handle : null;
    const out = await saveBlob(csvBlob(wb, doc.active, doc.csv), { kind: KINDS.csv, suggestedName: doc.name, handle });
    if (!reportOutcome(out, 'Saved')) return false;
    s.markSaved(doc.id, savedPatch(out));
    return true;
  }

  if (doc.format === 'xls' && !doc.xlsNoticeShown) {
    const ok = await confirmDialog(
      'Save as .xlsx',
      `“${doc.name}” is a legacy Excel 97–2003 (.xls) file. GridMark saves edits as a new .xlsx workbook (Excel 2007+); the original .xls file is not changed. Values, formulas, sheets, merges and number formats are kept; text colors, fonts and borders from the original .xls were not imported.`,
      'Continue as .xlsx',
    );
    if (!ok) {
      status('Save cancelled.');
      return false;
    }
    s.updateDoc(doc.id, { xlsNoticeShown: true });
  }

  s.setBusy('Building .xlsx…');
  let built: { blob: Blob; warnings: string[] };
  try {
    built = await xlsxBlob(wb);
  } finally {
    s.setBusy(null);
  }
  const handle = !saveAs && doc.format === 'xlsx' && doc.handle && /\.xlsx$/i.test(doc.handle.name) ? doc.handle : null;
  const out = await saveBlob(built.blob, { kind: KINDS.xlsx, suggestedName: withExtension(doc.name, 'xlsx'), handle });
  if (!reportOutcome(out, 'Saved')) return false;
  const converted = doc.format === 'xls' || doc.format === 'csv' || doc.format === 'new';
  const patch = savedPatch(out);
  s.markSaved(doc.id, {
    ...patch,
    format: 'xlsx',
    warnings: built.warnings.length ? [...built.warnings, ...currentDoc(doc.id)!.warnings] : currentDoc(doc.id)!.warnings,
  });
  if (built.warnings.length) status(built.warnings[0], 'warning');
  else if (converted && doc.format !== 'xlsx')
    status(`${out.status === 'downloaded' ? 'Download started' : 'Saved'}: ${patch.name} (converted from .${doc.format === 'new' ? 'new workbook' : doc.format} to .xlsx)`, 'success');
  return true;
}

// ---------- export ----------

export type ExportFormat = 'md' | 'html' | 'pdf' | 'csv' | 'xlsx';

export async function exportDoc(id: string, format: ExportFormat): Promise<boolean> {
  mdFlush.get(id)?.();
  const doc = currentDoc(id);
  if (!doc) return false;
  try {
    if (doc.kind === 'markdown') return await exportMarkdown(doc, format);
    return await exportSheet(doc, format);
  } catch (e) {
    status(`Export failed: ${errorMessage(e)}`, 'error');
    await openDialog({ title: 'Export failed', body: `Nothing was exported: ${errorMessage(e)}`, buttons: [{ label: 'OK', value: 'ok', variant: 'primary' }], testId: 'error-dialog' });
    return false;
  }
}

async function exportMarkdown(doc: MarkdownDoc, format: ExportFormat): Promise<boolean> {
  if (format === 'md') return reportOutcome(await saveBlob(markdownBlob(doc), { kind: KINDS.md, suggestedName: doc.name }), 'Exported');
  if (format === 'html') {
    const { html } = buildStandaloneHtml(doc.markdown, documentTitle(doc.markdown, doc.name));
    return reportOutcome(await saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), { kind: KINDS.html, suggestedName: withExtension(doc.name, 'html') }), 'Exported');
  }
  if (format === 'pdf') {
    const r = await openDialog({
      title: 'Export as PDF',
      testId: 'pdf-dialog',
      body: 'GridMark prepares a print layout and opens your browser’s print dialog. Choose “Save as PDF” as the destination to create the file.',
      fields: [
        { type: 'radio', name: 'orientation', label: 'Orientation', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
        { type: 'checkbox', name: 'dark', label: 'Keep dark background', help: 'Off by default: PDFs use a light, printer-friendly style.' },
      ],
      values: { orientation: 'portrait', dark: false },
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Open print dialog', value: 'ok', variant: 'primary' },
      ],
    });
    if (r.button !== 'ok') return false;
    printMarkdown(doc.markdown, { orientation: r.values.orientation === 'landscape' ? 'landscape' : 'portrait', darkBackground: !!r.values.dark });
    status('Print dialog opened — choose “Save as PDF” as the destination to create the PDF.');
    return true;
  }
  return false;
}

async function exportSheet(doc: SheetDoc, format: ExportFormat): Promise<boolean> {
  const wb = doc.history.present;
  const active = wb.sheets[doc.active];
  if (format === 'xlsx') {
    const s = getState();
    s.setBusy('Building .xlsx…');
    let built: { blob: Blob; warnings: string[] };
    try {
      built = await xlsxBlob(wb);
    } finally {
      s.setBusy(null);
    }
    const ok = reportOutcome(await saveBlob(built.blob, { kind: KINDS.xlsx, suggestedName: withExtension(doc.name, 'xlsx') }), 'Exported');
    if (ok && built.warnings.length) status(built.warnings[0], 'warning');
    return ok;
  }
  if (format === 'csv') {
    const r = await openDialog({
      title: 'Export as CSV',
      testId: 'csv-dialog',
      body: h(
        'p',
        null,
        'Scope: ',
        h('strong', null, `active sheet “${active.name}” only`),
        wb.sheets.length > 1 ? ` (${wb.sheets.length - 1} other sheet${wb.sheets.length > 2 ? 's are' : ' is'} not included).` : '.',
        ' CSV stores values only — formatting is not included.',
      ),
      fields: [
        { type: 'select', name: 'delimiter', label: 'Delimiter', options: (Object.keys(DELIMITER_LABELS) as Delimiter[]).map((d) => ({ value: d, label: DELIMITER_LABELS[d] })) },
        { type: 'checkbox', name: 'bom', label: 'Include UTF-8 BOM (helps Excel detect UTF-8)' },
        { type: 'select', name: 'lineEnding', label: 'Line endings', options: [{ value: '\r\n', label: 'Windows / RFC 4180 (CRLF)' }, { value: '\n', label: 'Unix (LF)' }] },
      ],
      values: { delimiter: doc.csv.delimiter, bom: doc.format === 'csv' ? doc.csv.bom : true, lineEnding: doc.csv.lineEnding },
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Export CSV', value: 'ok', variant: 'primary' },
      ],
    });
    if (r.button !== 'ok') return false;
    const opts = { delimiter: r.values.delimiter as Delimiter, bom: !!r.values.bom, lineEnding: (r.values.lineEnding as '\n' | '\r\n') ?? '\r\n' };
    const base = wb.sheets.length > 1 ? `${doc.name.replace(/\.[^.]+$/, '')} - ${active.name}` : doc.name;
    return reportOutcome(await saveBlob(csvBlob(wb, doc.active, opts), { kind: KINDS.csv, suggestedName: withExtension(base, 'csv') }), 'Exported');
  }
  if (format === 'pdf') {
    const cells = countWorkbookCells(wb);
    const r = await openDialog({
      title: 'Export as PDF',
      testId: 'pdf-dialog',
      body: 'GridMark prepares a print layout and opens your browser’s print dialog. Choose “Save as PDF” as the destination to create the file.',
      fields: [
        { type: 'radio', name: 'scope', label: 'Sheets', options: [{ value: 'active', label: `Active sheet (“${active.name}”)` }, ...(wb.sheets.length > 1 ? [{ value: 'all', label: `All ${wb.sheets.length} sheets` }] : [])] },
        { type: 'radio', name: 'orientation', label: 'Orientation', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
        { type: 'checkbox', name: 'fit', label: 'Fit columns to page width', help: 'Scales wide sheets down so no columns are cut off.' },
        { type: 'checkbox', name: 'gridlines', label: 'Print gridlines' },
        { type: 'checkbox', name: 'headings', label: 'Print row and column headings (A, B, C… / 1, 2, 3…)' },
      ],
      values: { scope: 'active', orientation: 'landscape', fit: true, gridlines: true, headings: false },
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Open print dialog', value: 'ok', variant: 'primary' },
      ],
    });
    if (r.button !== 'ok') return false;
    if (cells > 50_000 && !(await confirmDialog('Large print', `This will lay out ${cells.toLocaleString()} cells for printing, which can take a while. Continue?`, 'Continue'))) return false;
    const sheets = r.values.scope === 'all' ? wb.sheets : [active];
    printSheets(sheets, {
      orientation: r.values.orientation === 'portrait' ? 'portrait' : 'landscape',
      fitToWidth: !!r.values.fit,
      gridlines: !!r.values.gridlines,
      headings: !!r.values.headings,
    });
    status('Print dialog opened — choose “Save as PDF” as the destination to create the PDF.');
    return true;
  }
  return false;
}

// ---------- close ----------

export async function closeDocWithConfirm(id: string): Promise<boolean> {
  mdFlush.get(id)?.();
  const doc = currentDoc(id);
  if (!doc) return true;
  if (isDirty(doc)) {
    const r = await openDialog({
      title: 'Unsaved changes',
      testId: 'discard-dialog',
      body: `“${doc.name}” has unsaved changes. Save them before closing?`,
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Discard changes', value: 'discard', variant: 'danger' },
        { label: 'Save', value: 'save', variant: 'primary' },
      ],
    });
    if (r.button === null) return false;
    if (r.button === 'save' && !(await saveDoc(id))) return false;
  }
  getState().closeDoc(id);
  mdFlush.delete(id);
  status(`Closed ${doc.name}`);
  return true;
}
