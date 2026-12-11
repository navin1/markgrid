import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ColorPicker } from '../components/ColorPicker';
import { Icon } from '../components/Icon';
import { MOD, Sep, ToolButton } from '../components/ToolButton';
import { PRESET_FILL_COLORS, PRESET_TEXT_COLORS } from '../sheet/colors';
import {
  type CellStyle,
  type Range,
  type Sheet,
  type StylePatch,
  applyStyle,
  cellAddress,
  clearFormatting,
  clearValues,
  colWidth,
  displayValue,
  editText,
  pasteValues,
  rowHeight,
  setCellText,
  setColWidth,
  setRowHeight,
  sheetHasContent,
  styleAt,
} from '../sheet/model';
import {
  addSheet,
  deleteCols,
  deleteRows,
  deleteSheet,
  duplicateSheet,
  insertCols,
  insertRows,
  renameSheet,
  replaceSheet,
  validateSheetName,
} from '../sheet/structure';
import { confirmDialog, openDialog, promptDialog } from './dialogs';
import { Grid, type Selection, selRange } from './Grid';
import { type SheetDoc, isSheetDirty, useStore } from './store';

const ORIGIN: Selection = { r: 0, c: 0, r2: 0, c2: 0 };

export function SheetView({ doc, active }: { doc: SheetDoc; active: boolean }) {
  const commitWorkbook = useStore((s) => s.commitWorkbook);
  const setActiveSheet = useStore((s) => s.setActiveSheet);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const setStatus = useStore((s) => s.setStatus);
  const theme = useStore((s) => s.theme);
  const wb = doc.history.present;
  const sheet = wb.sheets[doc.active] ?? wb.sheets[0];

  // selection per sheet id, kept while switching sheets
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const sel = clampSel(selections[sheet.id] ?? ORIGIN, sheet);
  const setSel = useCallback((s: Selection) => setSelections((m) => ({ ...m, [sheet.id]: clampSel(s, sheet) })), [sheet]);
  const [focusToken, setFocusToken] = useState(0);
  const [editRequest, setEditRequest] = useState<{ token: number; text?: string } | null>(null);
  const refocus = () => setFocusToken((t) => t + 1);

  // ---------- find ----------
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [filter, setFilter] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);
  const findInput = useRef<HTMLInputElement>(null);

  const matchList = useMemo(() => {
    if (!findOpen || !query) return [] as { r: number; c: number }[];
    const q = matchCase ? query : query.toLowerCase();
    const out: { r: number; c: number }[] = [];
    sheet.rows.forEach((row, r) => {
      row?.forEach((cell, c) => {
        if (!cell || out.length >= 100_000) return;
        const v = displayValue(cell);
        if ((matchCase ? v : v.toLowerCase()).includes(q)) out.push({ r, c });
      });
    });
    return out;
  }, [findOpen, query, matchCase, sheet.rows]);
  const matchSet = useMemo(() => (matchList.length ? new Set(matchList.map((m) => `${m.r},${m.c}`)) : null), [matchList]);
  const visibleRows = useMemo(() => {
    if (!filter || !findOpen || !query) return null;
    const rows = new Set<number>([0]); // keep the first (header) row visible
    for (const m of matchList) rows.add(m.r);
    return [...rows].sort((a, b) => a - b);
  }, [filter, findOpen, query, matchList]);
  const current = matchList.length ? matchList[Math.min(matchIndex, matchList.length - 1)] : null;

  const gotoMatch = (delta: number) => {
    if (!matchList.length) return;
    const next = (matchIndex + delta + matchList.length) % matchList.length;
    setMatchIndex(next);
    const m = matchList[next];
    setSel({ r: m.r, c: m.c, r2: m.r, c2: m.c });
  };
  useEffect(() => setMatchIndex(0), [query, matchCase]);

  // ---------- commands ----------
  const commitSheet = useCallback(
    (next: Sheet) => commitWorkbook(doc.id, replaceSheet(wb, doc.active, next)),
    [commitWorkbook, doc.id, doc.active, wb],
  );
  const range = selRange(sel);
  const style: CellStyle = styleAt(sheet, sel.r, sel.c);

  const patchStyle = (patch: StylePatch) => {
    commitSheet(applyStyle(sheet, range, patch));
    refocus();
  };
  const toggle = (k: 'bold' | 'italic' | 'underline' | 'wrap') => patchStyle({ [k]: !style[k] });

  const structural = (fn: () => void) => {
    fn();
    refocus();
  };
  const rowsSelected = range.r1 - range.r0 + 1;
  const colsSelected = range.c1 - range.c0 + 1;

  const resizeDialog = async () => {
    const r = await openDialog({
      title: 'Row height and column width',
      body: `Applies to ${colsSelected === 1 ? `column ${cellAddress(0, range.c0).replace(/\d+/, '')}` : `${colsSelected} columns`} and ${rowsSelected === 1 ? `row ${range.r0 + 1}` : `${rowsSelected} rows`} in the selection. Sizes are in pixels.`,
      fields: [
        { type: 'number', name: 'width', label: 'Column width (px)', min: 16, max: 2000 },
        { type: 'number', name: 'height', label: 'Row height (px)', min: 12, max: 1000 },
      ],
      values: { width: String(colWidth(sheet, range.c0)), height: String(rowHeight(sheet, range.r0)) },
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Apply', value: 'ok', variant: 'primary' },
      ],
      validate: (_b, v) => {
        const w = Number(v.width);
        const h = Number(v.height);
        if (!Number.isFinite(w) || w < 16 || w > 2000) return 'Column width must be between 16 and 2000.';
        if (!Number.isFinite(h) || h < 12 || h > 1000) return 'Row height must be between 12 and 1000.';
        return null;
      },
    });
    if (r.button !== 'ok') return refocus();
    const cols = Array.from({ length: colsSelected }, (_, i) => range.c0 + i);
    const rows = Array.from({ length: Math.min(rowsSelected, 10_000) }, (_, i) => range.r0 + i);
    let next = setColWidth(sheet, cols, Number(r.values.width));
    next = setRowHeight(next, rows, Number(r.values.height));
    commitSheet(next);
    refocus();
  };

  // ---------- sheets ----------
  const switchSheet = (i: number) => {
    setActiveSheet(doc.id, i);
  };
  const onAddSheet = () => {
    const { wb: next, index } = addSheet(wb);
    commitWorkbook(doc.id, next, index);
    setStatus(`Added sheet “${next.sheets[index].name}”`);
  };
  const onRename = async (i: number) => {
    const name = await promptDialog('Rename sheet', 'Sheet name', wb.sheets[i].name, {
      validate: (v) => validateSheetName(wb, v, i),
      confirmLabel: 'Rename',
    });
    if (name === null || name.trim() === wb.sheets[i].name) return;
    commitWorkbook(doc.id, renameSheet(wb, i, name), i);
    setStatus(`Renamed sheet to “${name.trim()}”`);
  };
  const onDuplicate = (i: number) => {
    const { wb: next, index } = duplicateSheet(wb, i);
    commitWorkbook(doc.id, next, index);
    setStatus(`Duplicated sheet as “${next.sheets[index].name}”`);
  };
  const onDelete = async (i: number) => {
    if (wb.sheets.length <= 1) {
      setStatus('A workbook needs at least one sheet.', 'warning');
      return;
    }
    const s = wb.sheets[i];
    if (sheetHasContent(s)) {
      const ok = await confirmDialog('Delete sheet', `Delete “${s.name}” and everything on it? You can undo this.`, 'Delete sheet', true);
      if (!ok) return;
    }
    commitWorkbook(doc.id, deleteSheet(wb, i), Math.max(0, Math.min(i, wb.sheets.length - 2)));
    setStatus(`Deleted sheet “${s.name}”`);
  };

  const activeCell = sheet.rows[sel.r]?.[sel.c];
  const formulaNote = activeCell?.f
    ? 'Formula — GridMark shows the cached value and does not recalculate. Editing replaces it with the typed value.'
    : null;

  const isCsv = doc.format === 'csv';
  const label = `${sheet.name} — spreadsheet`;

  return (
    <section
      className="gm-view gm-sheet-view"
      hidden={!active}
      aria-label={`Spreadsheet: ${doc.name}`}
      data-testid="sheet-view"
      onKeyDownCapture={(e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          setFindOpen(true);
          requestAnimationFrame(() => findInput.current?.focus());
        }
      }}
    >
      <div className="gm-toolbar" role="toolbar" aria-label="Spreadsheet tools">
        <ToolButton icon="undo" label="Undo" shortcut={`${MOD}Z`} disabled={!doc.history.past.length} onClick={() => (undo(doc.id), refocus())} testId="sheet-undo" />
        <ToolButton icon="redo" label="Redo" shortcut={`${MOD}Shift+Z`} disabled={!doc.history.future.length} onClick={() => (redo(doc.id), refocus())} testId="sheet-redo" />
        <Sep />
        <ToolButton icon="bold" label="Bold" shortcut={`${MOD}B`} pressed={!!style.bold} onClick={() => toggle('bold')} testId="sheet-bold" />
        <ToolButton icon="italic" label="Italic" shortcut={`${MOD}I`} pressed={!!style.italic} onClick={() => toggle('italic')} testId="sheet-italic" />
        <ToolButton icon="underline" label="Underline" shortcut={`${MOD}U`} pressed={!!style.underline} onClick={() => toggle('underline')} />
        <ColorPicker
          label="Text color"
          icon="textColor"
          presets={PRESET_TEXT_COLORS}
          current={style.color}
          clearLabel="Reset text color"
          testId="sheet-text-color"
          onPick={(c) => patchStyle({ color: c })}
          onClear={() => patchStyle({ color: null })}
        />
        <ColorPicker
          label="Fill color"
          icon="highlight"
          presets={PRESET_FILL_COLORS}
          current={style.fill}
          clearLabel="Remove fill"
          testId="sheet-fill"
          onPick={(c) => patchStyle({ fill: c })}
          onClear={() => patchStyle({ fill: null })}
        />
        <ToolButton icon="clear" label="Clear formatting" onClick={() => (commitSheet(clearFormatting(sheet, range)), refocus())} testId="sheet-clear-format" />
        <Sep />
        <ToolButton icon="alignLeft" label="Align left" pressed={style.align === 'left'} onClick={() => patchStyle({ align: style.align === 'left' ? null : 'left' })} />
        <ToolButton icon="alignCenter" label="Align center" pressed={style.align === 'center'} onClick={() => patchStyle({ align: style.align === 'center' ? null : 'center' })} />
        <ToolButton icon="alignRight" label="Align right" pressed={style.align === 'right'} onClick={() => patchStyle({ align: style.align === 'right' ? null : 'right' })} />
        <ToolButton icon="wrap" label="Wrap text" pressed={!!style.wrap} onClick={() => toggle('wrap')} />
        <Sep />
        <ToolButton icon="rowAbove" label="Insert row above" onClick={() => structural(() => commitWorkbook(doc.id, insertRows(wb, doc.active, range.r0, rowsSelected > 1000 ? 1 : rowsSelected)))} testId="row-above" />
        <ToolButton
          icon="rowBelow"
          label="Insert row below"
          onClick={() =>
            structural(() => {
              commitWorkbook(doc.id, insertRows(wb, doc.active, range.r1 + 1, rowsSelected > 1000 ? 1 : rowsSelected));
              setSel({ r: range.r1 + 1, c: sel.c, r2: range.r1 + 1, c2: sel.c });
            })
          }
          testId="row-below"
        />
        <ToolButton icon="colLeft" label="Insert column left" onClick={() => structural(() => commitWorkbook(doc.id, insertCols(wb, doc.active, range.c0, colsSelected > 200 ? 1 : colsSelected)))} testId="col-left" />
        <ToolButton
          icon="colRight"
          label="Insert column right"
          onClick={() =>
            structural(() => {
              commitWorkbook(doc.id, insertCols(wb, doc.active, range.c1 + 1, colsSelected > 200 ? 1 : colsSelected));
              setSel({ r: sel.r, c: range.c1 + 1, r2: sel.r, c2: range.c1 + 1 });
            })
          }
          testId="col-right"
        />
        <ToolButton
          icon="delRow"
          label={rowsSelected > 1 ? `Delete ${rowsSelected} rows` : 'Delete row'}
          onClick={() =>
            structural(() => {
              commitWorkbook(doc.id, deleteRows(wb, doc.active, range.r0, rowsSelected));
              setSel({ r: range.r0, c: sel.c, r2: range.r0, c2: sel.c });
            })
          }
          testId="row-delete"
        />
        <ToolButton
          icon="delCol"
          label={colsSelected > 1 ? `Delete ${colsSelected} columns` : 'Delete column'}
          onClick={() =>
            structural(() => {
              commitWorkbook(doc.id, deleteCols(wb, doc.active, range.c0, colsSelected));
              setSel({ r: sel.r, c: range.c0, r2: sel.r, c2: range.c0 });
            })
          }
          testId="col-delete"
        />
        <ToolButton icon="size" label="Row height and column width…" onClick={() => void resizeDialog()} preserveFocus={false} testId="size" />
        <Sep />
        <ToolButton
          icon="find"
          label="Find"
          shortcut={`${MOD}F`}
          pressed={findOpen}
          onClick={() => {
            setFindOpen((o) => !o);
            requestAnimationFrame(() => findInput.current?.focus());
          }}
          preserveFocus={false}
          testId="find-toggle"
        />
      </div>

      {findOpen && (
        <div className="gm-findbar" role="search" aria-label="Find in sheet">
          <label htmlFor={`find-${doc.id}`}>Find</label>
          <input
            id={`find-${doc.id}`}
            ref={findInput}
            type="search"
            value={query}
            data-testid="find-input"
            placeholder="Search values…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                gotoMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
                refocus();
              }
            }}
          />
          <span className="gm-find-count" role="status" aria-live="polite" data-testid="find-count">
            {query ? (matchList.length ? `${Math.min(matchIndex, matchList.length - 1) + 1} of ${matchList.length}${matchList.length >= 100_000 ? '+' : ''}` : 'No matches') : ''}
          </span>
          <button type="button" className="gm-tool" aria-label="Previous match" onClick={() => gotoMatch(-1)} disabled={!matchList.length}>
            ↑
          </button>
          <button type="button" className="gm-tool" aria-label="Next match" onClick={() => gotoMatch(1)} disabled={!matchList.length}>
            ↓
          </button>
          <label className="gm-check">
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case
          </label>
          <label className="gm-check">
            <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} data-testid="find-filter" /> Show only matching rows
          </label>
          <button
            type="button"
            className="gm-tool"
            aria-label="Close find"
            onClick={() => {
              setFindOpen(false);
              refocus();
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      )}

      <div className="gm-cellbar">
        <span className="gm-addr" data-testid="cell-address" aria-label="Selected cell">
          {range.r0 === range.r1 && range.c0 === range.c1 ? cellAddress(sel.r, sel.c) : `${cellAddress(range.r0, range.c0)}:${cellAddress(range.r1, range.c1)}`}
        </span>
        {activeCell?.f && (
          <span className="gm-fx" title={formulaNote ?? undefined} aria-label="Formula cell">
            ƒx
          </span>
        )}
        <input
          className="gm-cellbar-input"
          aria-label={`Contents of ${cellAddress(sel.r, sel.c)}`}
          aria-describedby={formulaNote ? `${doc.id}-fnote` : undefined}
          data-testid="cellbar-input"
          value={editText(activeCell)}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'F2') {
              e.preventDefault();
              setEditRequest({ token: Date.now() });
            }
          }}
          onDoubleClick={() => setEditRequest({ token: Date.now() })}
        />
        {formulaNote && (
          <span id={`${doc.id}-fnote`} className="gm-fnote">
            {formulaNote}
          </span>
        )}
        {isCsv && <span className="gm-badge" title="CSV stores values only">CSV · values only</span>}
      </div>

      <Grid
        key={sheet.id}
        sheet={sheet}
        sel={sel}
        onSelect={setSel}
        onCommit={(r, c, text) => commitSheet(setCellText(sheet, r, c, text))}
        onClear={(rg: Range) => commitSheet(clearValues(sheet, rg))}
        onPaste={(r, c, rows) => commitSheet(pasteValues(sheet, r, c, rows))}
        onResizeCols={(cols, px) => commitSheet(setColWidth(sheet, cols, px))}
        onResizeRows={(rows, px) => commitSheet(setRowHeight(sheet, rows, px))}
        onUndo={() => undo(doc.id)}
        onRedo={() => redo(doc.id)}
        onToggleStyle={(k) => toggle(k)}
        visibleRows={visibleRows}
        matches={matchSet}
        currentMatch={current ? `${current.r},${current.c}` : null}
        dark={theme === 'dark'}
        focusToken={focusToken}
        editRequest={editRequest}
        label={label}
      />

      <div className="gm-sheettabs" data-testid="sheet-tabs">
        <div role="tablist" aria-label="Sheets" className="gm-sheettab-list">
          {wb.sheets.map((s, i) => {
            const dirty = isSheetDirty(doc, s);
            const selected = i === doc.active;
            return (
              <div key={s.id} className={`gm-sheettab${selected ? ' is-active' : ''}`}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  data-testid={`sheet-tab-${i}`}
                  onClick={() => switchSheet(i)}
                  onDoubleClick={() => void onRename(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + wb.sheets.length) % wb.sheets.length;
                      switchSheet(n);
                      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="sheet-tab-${n}"]`)?.focus());
                    } else if (e.key === 'F2') {
                      e.preventDefault();
                      void onRename(i);
                    }
                  }}
                >
                  {s.ext?.state && s.ext.state !== 'visible' && <span className="gm-hidden-tag">(hidden) </span>}
                  {s.name}
                  {dirty && (
                    <span className="gm-dirty" aria-label="unsaved changes" title="Unsaved changes">
                      ●
                    </span>
                  )}
                </button>
                {selected && (
                  <SheetMenu
                    name={s.name}
                    onRename={() => void onRename(i)}
                    onDuplicate={() => onDuplicate(i)}
                    onDelete={() => void onDelete(i)}
                    canDelete={wb.sheets.length > 1}
                  />
                )}
              </div>
            );
          })}
        </div>
        <button type="button" className="gm-tool" aria-label="Add sheet" title="Add sheet" onClick={onAddSheet} data-testid="add-sheet">
          <Icon name="plus" />
        </button>
      </div>
    </section>
  );
}

function SheetMenu({ name, onRename, onDuplicate, onDelete, canDelete }: { name: string; onRename: () => void; onDuplicate: () => void; onDelete: () => void; canDelete: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, bottom: 0 });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus());
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const item = (label: string, fn: () => void, testId: string, disabled = false) => (
    <li
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      onClick={() => {
        if (disabled) return;
        setOpen(false);
        fn();
      }}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
          e.preventDefault();
          setOpen(false);
          fn();
        }
      }}
    >
      {label}
    </li>
  );
  return (
    <div className="gm-sheetmenu" ref={ref}>
      <button type="button" className="gm-tool" aria-label={`Sheet options for ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          // The tab strip scrolls horizontally (and therefore clips); anchor the menu to the viewport.
          setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - 230)), bottom: window.innerHeight - r.top + 4 });
          setOpen((o) => !o);
        }} data-testid="sheet-menu">
        <Icon name="more" />
      </button>
      {open && (
        <ul
          role="menu"
          className="gm-menu-list gm-menu-fixed"
          style={{ left: pos.left, bottom: pos.bottom }}
          onKeyDown={(e) => {
            const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
            const i = items.indexOf(document.activeElement as HTMLElement);
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              items[(i + 1) % items.length]?.focus();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              items[(i - 1 + items.length) % items.length]?.focus();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
          }}
        >
          {item('Rename…', onRename, 'sheet-rename')}
          {item('Duplicate', onDuplicate, 'sheet-duplicate')}
          {item('Delete…', onDelete, 'sheet-delete', !canDelete)}
        </ul>
      )}
    </div>
  );
}

function clampSel(s: Selection, sheet: Sheet): Selection {
  const cr = (v: number) => Math.max(0, Math.min(sheet.rowCount - 1, v));
  const cc = (v: number) => Math.max(0, Math.min(sheet.colCount - 1, v));
  return { r: cr(s.r), c: cc(s.c), r2: cr(s.r2), c2: cc(s.c2) };
}
