// Virtualized, editable spreadsheet grid. Only the visible window of cells is rendered;
// sticky headers; row/column resize; merged cells; keyboard navigation; clipboard (TSV).

import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseCsv } from '../sheet/csv';
import { luminance } from '../sheet/colors';
import {
  type Cell,
  type Range,
  type Sheet,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  cellAddress,
  colLabel,
  displayValue,
  editText,
  normRange,
} from '../sheet/model';

export interface Selection {
  r: number;
  c: number;
  r2: number;
  c2: number;
}

export const selRange = (s: Selection): Range => normRange({ r0: s.r, c0: s.c, r1: s.r2, c1: s.c2 });

export interface GridProps {
  sheet: Sheet;
  sel: Selection;
  onSelect: (sel: Selection) => void;
  onCommit: (r: number, c: number, text: string) => void;
  onClear: (range: Range) => void;
  onPaste: (r: number, c: number, rows: string[][]) => void;
  onResizeCols: (cols: number[], px: number) => void;
  onResizeRows: (rows: number[], px: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleStyle: (k: 'bold' | 'italic' | 'underline') => void;
  /** Row indices to show (filter), or null for all rows. */
  visibleRows: number[] | null;
  matches: Set<string> | null;
  currentMatch: string | null;
  dark: boolean;
  /** Bumps to request focus on the grid. */
  focusToken?: number;
  /** Start editing the active cell (from the formula bar, etc.). */
  editRequest?: { token: number; text?: string } | null;
  label: string;
}

const HEADER_H = 26;
const ROW_HEADER_W = 52;
const OVERSCAN = 4;

interface EditState {
  r: number;
  c: number;
  text: string;
}

function prefix(count: number, size: (i: number) => number): Float64Array {
  const out = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) out[i + 1] = out[i] + size(i);
  return out;
}

/** Largest i with offsets[i] <= y. */
function findIndex(offsets: Float64Array, y: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

function cellStyle(cell: Cell | undefined, dark: boolean): CSSProperties | undefined {
  const s = cell?.s;
  const css: CSSProperties = {};
  if (typeof cell?.v === 'number' && !s?.align) css.textAlign = 'right';
  else if (typeof cell?.v === 'boolean' && !s?.align) css.textAlign = 'center';
  if (!s) return css;
  if (s.bold) css.fontWeight = 700;
  if (s.italic) css.fontStyle = 'italic';
  if (s.underline) css.textDecoration = 'underline';
  if (s.align) css.textAlign = s.align;
  if (s.wrap) css.whiteSpace = 'pre-wrap';
  if (s.fill) {
    css.background = s.fill;
    css.color = s.color ?? (luminance(s.fill) < 0.35 ? '#ffffff' : '#111111');
  } else if (s.color) {
    css.color = s.color;
    // keep explicitly dark text readable on the dark theme
    if (dark && luminance(s.color) < 0.12) css.background = '#e9ecef';
  }
  return css;
}

export function Grid(props: GridProps) {
  const { sheet, sel, onSelect, visibleRows, matches, currentMatch, dark } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [view, setView] = useState({ top: 0, left: 0, width: 800, height: 600 });
  const [editing, setEditing] = useState<EditState | null>(null);
  const [resize, setResize] = useState<{ kind: 'col' | 'row'; index: number; size: number } | null>(null);
  const dragging = useRef<null | 'cells' | 'cols' | 'rows'>(null);

  const rowCount = visibleRows ? visibleRows.length : sheet.rowCount;
  const rowAt = useCallback((i: number) => (visibleRows ? visibleRows[i] : i), [visibleRows]);
  const rowIndexMap = useMemo(() => {
    if (!visibleRows) return null;
    const m = new Map<number, number>();
    visibleRows.forEach((r, i) => m.set(r, i));
    return m;
  }, [visibleRows]);
  const indexOfRow = useCallback((r: number) => (rowIndexMap ? (rowIndexMap.get(r) ?? -1) : r), [rowIndexMap]);

  const colW = useCallback(
    (c: number) => (resize?.kind === 'col' && resize.index === c ? resize.size : (sheet.colWidths[c] ?? DEFAULT_COL_WIDTH)),
    [sheet.colWidths, resize],
  );
  const rowH = useCallback(
    (r: number) => (resize?.kind === 'row' && resize.index === r ? resize.size : (sheet.rowHeights[r] ?? DEFAULT_ROW_HEIGHT)),
    [sheet.rowHeights, resize],
  );
  const colX = useMemo(() => prefix(sheet.colCount, colW), [sheet.colCount, colW]);
  const rowY = useMemo(() => prefix(rowCount, (i) => rowH(rowAt(i))), [rowCount, rowH, rowAt]);
  const totalW = colX[sheet.colCount];
  const totalH = rowY[rowCount];

  // track viewport size
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setView((v) => ({ ...v, width: el.clientWidth, height: el.clientHeight, top: el.scrollTop, left: el.scrollLeft }));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current!;
    setView((v) => ({ ...v, top: el.scrollTop, left: el.scrollLeft }));
  };

  const firstRow = findIndex(rowY, Math.max(0, view.top));
  const lastRow = Math.min(rowCount - 1, findIndex(rowY, view.top + view.height) + OVERSCAN);
  const firstCol = findIndex(colX, Math.max(0, view.left));
  const lastCol = Math.min(sheet.colCount - 1, findIndex(colX, view.left + view.width) + 1);
  const r0 = Math.max(0, firstRow - OVERSCAN);

  // ---------- focus & scrolling ----------
  useEffect(() => {
    if (props.focusToken) scroller.current?.focus({ preventScroll: true });
  }, [props.focusToken]);

  const scrollIntoView = useCallback(
    (r: number, c: number) => {
      const el = scroller.current;
      if (!el) return;
      const i = indexOfRow(r);
      if (i < 0) return;
      const top = rowY[i];
      const bottom = rowY[i + 1];
      const left = colX[c];
      const right = colX[c + 1];
      const viewH = el.clientHeight - HEADER_H;
      const viewW = el.clientWidth - ROW_HEADER_W;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (bottom > el.scrollTop + viewH) el.scrollTop = bottom - viewH;
      if (left < el.scrollLeft) el.scrollLeft = left;
      else if (right > el.scrollLeft + viewW) el.scrollLeft = right - viewW;
    },
    [rowY, colX, indexOfRow],
  );

  // Header clicks / select-all select whole rows or columns: keep the current scroll position.
  const skipScroll = useRef(false);
  useEffect(() => {
    if (skipScroll.current) {
      skipScroll.current = false;
      return;
    }
    scrollIntoView(sel.r2, sel.c2);
  }, [sel.r2, sel.c2, scrollIntoView]);

  // ---------- editing ----------
  const startEdit = useCallback(
    (text?: string) => {
      setEditing({ r: sel.r, c: sel.c, text: text ?? editText(sheet.rows[sel.r]?.[sel.c]) });
    },
    [sel.r, sel.c, sheet.rows],
  );

  useEffect(() => {
    if (props.editRequest) startEdit(props.editRequest.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.editRequest?.token]);

  // Layout effect: focus moves to the editor before the next keystroke is dispatched.
  useLayoutEffect(() => {
    if (!editing) return;
    const t = editorRef.current;
    if (t) {
      t.focus();
      const n = t.value.length;
      t.setSelectionRange(n, n);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.r, editing?.c]);

  // Leaving the sheet (switching sheets) cancels an open editor.
  useEffect(() => setEditing(null), [sheet.id]);

  const move = useCallback(
    (dr: number, dc: number, extend = false) => {
      const baseR = extend ? sel.r2 : sel.r;
      const baseC = extend ? sel.c2 : sel.c;
      const idx = indexOfRow(baseR);
      const ni = Math.max(0, Math.min(rowCount - 1, (idx < 0 ? 0 : idx) + dr));
      const nr = rowAt(ni) ?? baseR;
      const nc = Math.max(0, Math.min(sheet.colCount - 1, baseC + dc));
      if (extend) onSelect({ ...sel, r2: nr, c2: nc });
      else onSelect({ r: nr, c: nc, r2: nr, c2: nc });
    },
    [sel, indexOfRow, rowAt, rowCount, sheet.colCount, onSelect],
  );

  // Ref mirror so a blur fired while the editor unmounts can't commit twice.
  const editingRef = useRef<EditState | null>(null);
  editingRef.current = editing;

  const commit = (dr: number, dc: number) => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    const { r, c, text } = current;
    setEditing(null);
    const before = editText(sheet.rows[r]?.[c]);
    if (text !== before) props.onCommit(r, c, text);
    scroller.current?.focus({ preventScroll: true });
    if (dr || dc) move(dr, dc);
  };

  const cancelEdit = () => {
    editingRef.current = null;
    setEditing(null);
    scroller.current?.focus({ preventScroll: true });
  };

  // ---------- keyboard ----------
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editing || e.target !== scroller.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const range = selRange(sel);
    const pageRows = Math.max(1, Math.floor((view.height - HEADER_H) / DEFAULT_ROW_HEIGHT) - 1);
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        if (mod) onSelect(e.shiftKey ? { ...sel, r2: rowAt(0) } : { r: rowAt(0), c: sel.c, r2: rowAt(0), c2: sel.c });
        else move(-1, 0, e.shiftKey);
        return;
      case 'ArrowDown':
        e.preventDefault();
        if (mod) {
          const last = rowAt(rowCount - 1);
          onSelect(e.shiftKey ? { ...sel, r2: last } : { r: last, c: sel.c, r2: last, c2: sel.c });
        } else move(1, 0, e.shiftKey);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        if (mod) onSelect(e.shiftKey ? { ...sel, c2: 0 } : { r: sel.r, c: 0, r2: sel.r, c2: 0 });
        else move(0, -1, e.shiftKey);
        return;
      case 'ArrowRight':
        e.preventDefault();
        if (mod) {
          const last = sheet.colCount - 1;
          onSelect(e.shiftKey ? { ...sel, c2: last } : { r: sel.r, c: last, r2: sel.r, c2: last });
        } else move(0, 1, e.shiftKey);
        return;
      case 'PageDown':
        e.preventDefault();
        move(pageRows, 0, e.shiftKey);
        return;
      case 'PageUp':
        e.preventDefault();
        move(-pageRows, 0, e.shiftKey);
        return;
      case 'Home':
        e.preventDefault();
        if (mod) onSelect({ r: rowAt(0), c: 0, r2: rowAt(0), c2: 0 });
        else onSelect(e.shiftKey ? { ...sel, c2: 0 } : { r: sel.r, c: 0, r2: sel.r, c2: 0 });
        return;
      case 'End':
        e.preventDefault();
        onSelect({ r: sel.r, c: sheet.colCount - 1, r2: sel.r, c2: sheet.colCount - 1 });
        return;
      case 'Tab':
        e.preventDefault();
        move(0, e.shiftKey ? -1 : 1);
        return;
      case 'Enter':
        e.preventDefault();
        move(e.shiftKey ? -1 : 1, 0);
        return;
      case 'F2':
        e.preventDefault();
        startEdit();
        return;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        props.onClear(range);
        return;
      default:
        break;
    }
    if (mod) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) props.onRedo();
        else props.onUndo();
      } else if (k === 'y') {
        e.preventDefault();
        props.onRedo();
      } else if (k === 'a') {
        e.preventDefault();
        skipScroll.current = true;
        onSelect({ r: 0, c: 0, r2: sheet.rowCount - 1, c2: sheet.colCount - 1 });
      } else if (k === 'b' || k === 'i' || k === 'u') {
        e.preventDefault();
        props.onToggleStyle(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline');
      }
      return;
    }
    if (e.key.length === 1 && !e.altKey) {
      e.preventDefault();
      startEdit(e.key);
    }
  };

  // ---------- clipboard ----------
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const rangeText = () => {
      const rg = selRange(sel);
      const lines: string[] = [];
      for (let r = rg.r0; r <= rg.r1; r++) {
        if (indexOfRow(r) < 0) continue;
        const parts: string[] = [];
        for (let c = rg.c0; c <= rg.c1; c++) {
          const v = displayValue(sheet.rows[r]?.[c]);
          parts.push(/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
        }
        lines.push(parts.join('\t'));
      }
      return lines.join('\n');
    };
    const onCopy = (e: ClipboardEvent) => {
      if (editing) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', rangeText());
    };
    const onCut = (e: ClipboardEvent) => {
      if (editing) return;
      onCopy(e);
      props.onClear(selRange(sel));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (editing) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text === undefined) return;
      e.preventDefault();
      const rows = parseCsv(text.replace(/\r?\n$/, ''), { delimiter: '\t' }).rows;
      if (rows.length) props.onPaste(sel.r, sel.c, rows);
    };
    el.addEventListener('copy', onCopy);
    el.addEventListener('cut', onCut);
    el.addEventListener('paste', onPaste);
    return () => {
      el.removeEventListener('copy', onCopy);
      el.removeEventListener('cut', onCut);
      el.removeEventListener('paste', onPaste);
    };
  }, [sel, sheet.rows, editing, props, indexOfRow]);

  // ---------- mouse ----------
  const cellFromPoint = (clientX: number, clientY: number) => {
    const el = scroller.current!;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - ROW_HEADER_W;
    const y = clientY - rect.top + el.scrollTop - HEADER_H;
    const i = Math.min(rowCount - 1, findIndex(rowY, Math.max(0, y)));
    const c = Math.min(sheet.colCount - 1, findIndex(colX, Math.max(0, x)));
    return { r: rowAt(i), c };
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const { r, c } = cellFromPoint(e.clientX, e.clientY);
      if (dragging.current === 'cells') onSelect({ ...sel, r2: r, c2: c });
      else {
        skipScroll.current = true;
        if (dragging.current === 'cols') onSelect({ ...sel, c2: c });
        else onSelect({ ...sel, r2: r });
      }
    };
    const onUp = () => {
      dragging.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  });

  const onCellMouseDown = (e: React.MouseEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    if (editing) commit(0, 0);
    e.preventDefault();
    scroller.current?.focus({ preventScroll: true });
    if (e.shiftKey) onSelect({ ...sel, r2: r, c2: c });
    else onSelect({ r, c, r2: r, c2: c });
    dragging.current = 'cells';
  };

  const lastRowIndex = sheet.rowCount - 1;
  const lastColIndex = sheet.colCount - 1;
  const onColHeaderDown = (e: React.MouseEvent, c: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (editing) commit(0, 0);
    scroller.current?.focus({ preventScroll: true });
    skipScroll.current = true;
    if (e.shiftKey) onSelect({ r: 0, c: sel.c, r2: lastRowIndex, c2: c });
    else onSelect({ r: 0, c, r2: lastRowIndex, c2: c });
    dragging.current = 'cols';
  };
  const onRowHeaderDown = (e: React.MouseEvent, r: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (editing) commit(0, 0);
    scroller.current?.focus({ preventScroll: true });
    skipScroll.current = true;
    if (e.shiftKey) onSelect({ r: sel.r, c: 0, r2: r, c2: lastColIndex });
    else onSelect({ r, c: 0, r2: r, c2: lastColIndex });
    dragging.current = 'rows';
  };

  const startResize = (e: React.MouseEvent, kind: 'col' | 'row', index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const start = kind === 'col' ? e.clientX : e.clientY;
    const startSize = kind === 'col' ? colW(index) : rowH(index);
    let size = startSize;
    const onMove = (ev: MouseEvent) => {
      size = Math.max(kind === 'col' ? 16 : 12, startSize + ((kind === 'col' ? ev.clientX : ev.clientY) - start));
      setResize({ kind, index, size });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setResize(null);
      if (size === startSize) return;
      const rg = selRange(sel);
      if (kind === 'col') {
        const whole = rg.r0 === 0 && rg.r1 === lastRowIndex && index >= rg.c0 && index <= rg.c1;
        props.onResizeCols(whole ? Array.from({ length: rg.c1 - rg.c0 + 1 }, (_, i) => rg.c0 + i) : [index], size);
      } else {
        const whole = rg.c0 === 0 && rg.c1 === lastColIndex && index >= rg.r0 && index <= rg.r1;
        props.onResizeRows(whole ? Array.from({ length: rg.r1 - rg.r0 + 1 }, (_, i) => rg.r0 + i) : [index], size);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ---------- render ----------
  const range = selRange(sel);
  const fullCols = range.r0 === 0 && range.r1 === lastRowIndex;
  const fullRows = range.c0 === 0 && range.c1 === lastColIndex;

  // merges intersecting the viewport (disabled while filtering)
  const mergeInfo = useMemo(() => {
    const masters = new Map<string, Range>();
    const covered = new Set<string>();
    if (visibleRows) return { masters, covered };
    for (const m of sheet.merges) {
      if (m.r1 < r0 || m.r0 > lastRow || m.c1 < firstCol || m.c0 > lastCol) continue;
      masters.set(`${m.r0},${m.c0}`, m);
      for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered.add(`${r},${c}`);
    }
    return { masters, covered };
  }, [sheet.merges, visibleRows, r0, lastRow, firstCol, lastCol]);

  const cells: React.ReactNode[] = [];
  const renderedMasters = new Set<string>();
  for (let i = r0; i <= lastRow; i++) {
    const r = rowAt(i);
    const row = sheet.rows[r];
    for (let c = firstCol; c <= lastCol; c++) {
      const key = `${r},${c}`;
      let m: Range | undefined;
      if (mergeInfo.covered.has(key)) {
        // render the merge master if it is scrolled out of view
        const master = [...mergeInfo.masters.values()].find((mm) => r >= mm.r0 && r <= mm.r1 && c >= mm.c0 && c <= mm.c1);
        if (!master) continue;
        const mk = `${master.r0},${master.c0}`;
        if (renderedMasters.has(mk)) continue;
        m = master;
      } else {
        m = mergeInfo.masters.get(key);
      }
      const rr = m ? m.r0 : r;
      const cc = m ? m.c0 : c;
      const mk = `${rr},${cc}`;
      if (m) {
        if (renderedMasters.has(mk)) continue;
        renderedMasters.add(mk);
      }
      const cell = m ? sheet.rows[rr]?.[cc] : row?.[c];
      const value = displayValue(cell);
      const isMatch = matches?.has(mk);
      const ri = indexOfRow(rr);
      const top = rowY[ri];
      const left = colX[cc];
      const width = m ? colX[m.c1 + 1] - left : colW(cc);
      const height = m ? rowY[indexOfRow(m.r1) + 1] - top : rowH(rr);
      const selected = rr >= range.r0 && rr <= range.r1 && cc >= range.c0 && cc <= range.c1;
      const isActive = rr === sel.r && cc === sel.c;
      if (!cell && !isMatch && !selected) continue; // empty cells are drawn by the grid background
      cells.push(
        <div
          key={mk}
          role="gridcell"
          aria-rowindex={rr + 1}
          aria-colindex={cc + 1}
          aria-selected={selected}
          id={isActive ? `${sheet.id}-active` : undefined}
          className={`gm-cell${isMatch ? ' is-match' : ''}${currentMatch === mk ? ' is-current-match' : ''}${cell?.f ? ' has-formula' : ''}${cell?.err ? ' is-error' : ''}`}
          style={{ top, left, width, height, ...cellStyle(cell, dark) }}
          title={cell?.f ? `=${cell.f}` : cell?.note || undefined}
          data-addr={cellAddress(rr, cc)}
        >
          {value}
        </div>,
      );
    }
  }

  // selection overlay (only drawn for visible rows)
  let selBox: CSSProperties | null = null;
  {
    const i0 = indexOfRow(range.r0);
    const i1 = indexOfRow(range.r1);
    if (i0 >= 0 && i1 >= 0) {
      selBox = {
        top: rowY[i0],
        left: colX[range.c0],
        width: colX[range.c1 + 1] - colX[range.c0],
        height: rowY[i1 + 1] - rowY[i0],
      };
    }
  }
  let activeBox: CSSProperties | null = null;
  {
    const ai = indexOfRow(sel.r);
    if (ai >= 0) {
      const m = sheet.merges.find((mm) => mm.r0 === sel.r && mm.c0 === sel.c);
      activeBox = {
        top: rowY[ai],
        left: colX[sel.c],
        width: m ? colX[m.c1 + 1] - colX[sel.c] : colW(sel.c),
        height: m && !visibleRows ? rowY[m.r1 + 1] - rowY[ai] : rowH(sel.r),
      };
    }
  }

  const colHeaders: React.ReactNode[] = [];
  for (let c = firstCol; c <= lastCol; c++) {
    const inSel = c >= range.c0 && c <= range.c1;
    colHeaders.push(
      <div
        key={c}
        role="columnheader"
        aria-colindex={c + 1}
        aria-selected={inSel && fullCols}
        className={`gm-colhead${inSel ? ' in-sel' : ''}${inSel && fullCols ? ' full' : ''}`}
        style={{ left: ROW_HEADER_W + colX[c], width: colW(c) }}
        onMouseDown={(e) => onColHeaderDown(e, c)}
      >
        {colLabel(c)}
        <span className="gm-resize-x" aria-hidden="true" onMouseDown={(e) => startResize(e, 'col', c)} />
      </div>,
    );
  }
  const rowHeaders: React.ReactNode[] = [];
  for (let i = r0; i <= lastRow; i++) {
    const r = rowAt(i);
    const inSel = r >= range.r0 && r <= range.r1;
    rowHeaders.push(
      <div
        key={r}
        role="rowheader"
        aria-rowindex={r + 1}
        aria-selected={inSel && fullRows}
        className={`gm-rowhead${inSel ? ' in-sel' : ''}${inSel && fullRows ? ' full' : ''}`}
        style={{ top: rowY[i], height: rowH(r) }}
        onMouseDown={(e) => onRowHeaderDown(e, r)}
      >
        {r + 1}
        <span className="gm-resize-y" aria-hidden="true" onMouseDown={(e) => startResize(e, 'row', r)} />
      </div>,
    );
  }

  const editBox = editing
    ? (() => {
        const i = indexOfRow(editing.r);
        if (i < 0) return null;
        return { top: rowY[i], left: colX[editing.c], minWidth: colW(editing.c), minHeight: rowH(editing.r) };
      })()
    : null;
  const activeCell = sheet.rows[sel.r]?.[sel.c];

  return (
    <div
      ref={scroller}
      className={`gm-grid${resize ? ' is-resizing' : ''}`}
      role="grid"
      aria-label={props.label}
      aria-rowcount={sheet.rowCount}
      aria-colcount={sheet.colCount}
      aria-multiselectable="true"
      aria-activedescendant={activeCell ? `${sheet.id}-active` : undefined}
      aria-describedby={`${sheet.id}-sr`}
      tabIndex={0}
      data-testid="grid"
      onScroll={onScroll}
      onKeyDown={onKeyDown}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.gm-colhead,.gm-rowhead')) return;
        startEdit();
      }}
    >
      <span id={`${sheet.id}-sr`} className="gm-visually-hidden" aria-live="polite">
        {`${cellAddress(sel.r, sel.c)}${range.r0 !== range.r1 || range.c0 !== range.c1 ? ` selected range ${cellAddress(range.r0, range.c0)} to ${cellAddress(range.r1, range.c1)}` : ''}: ${displayValue(activeCell) || 'empty'}`}
      </span>
      <div className="gm-grid-inner" style={{ width: ROW_HEADER_W + totalW, height: HEADER_H + totalH }}>
        <div className="gm-colheads" style={{ width: ROW_HEADER_W + totalW, height: HEADER_H }}>
          <div
            className="gm-corner"
            style={{ width: ROW_HEADER_W, height: HEADER_H }}
            role="button"
            aria-label="Select all cells"
            onMouseDown={(e) => {
              e.preventDefault();
              skipScroll.current = true;
              onSelect({ r: 0, c: 0, r2: lastRowIndex, c2: lastColIndex });
            }}
          />
          {colHeaders}
        </div>
        <div className="gm-rowheads" style={{ width: ROW_HEADER_W, height: totalH }}>
          {rowHeaders}
        </div>
        <div
          className="gm-cells"
          style={{ top: HEADER_H, left: ROW_HEADER_W, width: totalW, height: totalH }}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('.gm-cell-editor')) return;
            const { r, c } = cellFromPoint(e.clientX, e.clientY);
            onCellMouseDown(e, r, c);
          }}
        >
          {cells}
          {selBox && <div className="gm-sel-range" style={selBox} aria-hidden="true" />}
          {activeBox && <div className="gm-sel-active" style={activeBox} aria-hidden="true" />}
          {editing && editBox && (
            <textarea
              ref={editorRef}
              className="gm-cell-editor"
              style={{ ...editBox, ...cellStyle(sheet.rows[editing.r]?.[editing.c], dark) }}
              value={editing.text}
              aria-label={`Edit cell ${cellAddress(editing.r, editing.c)}`}
              data-testid="cell-editor"
              spellCheck={false}
              rows={1}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              onBlur={() => commit(0, 0)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.altKey) {
                  e.preventDefault();
                  const t = e.currentTarget;
                  const { selectionStart: a, selectionEnd: b } = t;
                  const text = editing.text.slice(0, a) + '\n' + editing.text.slice(b);
                  setEditing({ ...editing, text });
                  requestAnimationFrame(() => t.setSelectionRange(a + 1, a + 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  commit(e.shiftKey ? -1 : 1, 0);
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  commit(0, e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelEdit();
                }
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
