// Formula *reference* maintenance — not a formula engine. GridMark never evaluates formulas;
// it only keeps the text of untouched formulas consistent when rows/columns/sheets change,
// the same way Excel rewrites references (A1 → A2 after inserting a row above).

import { MAX_COLS, MAX_ROWS, colIndex, colLabel } from './model';

interface Endpoint {
  col?: number;
  row?: number;
  colAbs: boolean;
  rowAbs: boolean;
}

interface Ref {
  /** Resolved sheet name the ref points to (formula's own sheet when unqualified). */
  sheet: string;
  /** Raw sheet prefix including '!', or '' when unqualified. */
  prefix: string;
  a: Endpoint;
  b?: Endpoint;
}

const REF_RE =
  /(?:('(?:[^']|'')+'|[A-Za-z_À-￿][\w.À-￿]*)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)/y;
const IDENT_RE = /[\w.$À-￿]+/y;

function parseEndpoint(s: string): Endpoint | null {
  const cell = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(s);
  if (cell) {
    const col = colIndex(cell[2]);
    const row = Number(cell[4]) - 1;
    if (col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
    return { col, row, colAbs: !!cell[1], rowAbs: !!cell[3] };
  }
  const colOnly = /^(\$?)([A-Za-z]{1,3})$/.exec(s);
  if (colOnly) {
    const col = colIndex(colOnly[2]);
    if (col >= MAX_COLS) return null;
    return { col, colAbs: !!colOnly[1], rowAbs: false };
  }
  const rowOnly = /^(\$?)(\d+)$/.exec(s);
  if (rowOnly) {
    const row = Number(rowOnly[2]) - 1;
    if (row < 0 || row >= MAX_ROWS) return null;
    return { row, rowAbs: !!rowOnly[1], colAbs: false };
  }
  return null;
}

function formatEndpoint(e: Endpoint): string {
  let s = '';
  if (e.col !== undefined) s += (e.colAbs ? '$' : '') + colLabel(e.col);
  if (e.row !== undefined) s += (e.rowAbs ? '$' : '') + String(e.row + 1);
  return s;
}

export function unquoteSheet(prefix: string): string {
  const name = prefix.endsWith('!') ? prefix.slice(0, -1) : prefix;
  if (name.startsWith("'") && name.endsWith("'")) return name.slice(1, -1).replace(/''/g, "'");
  return name;
}

export function quoteSheet(name: string): string {
  const bare = /^[A-Za-z_À-￿][\w.À-￿]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name);
  return bare ? name : `'${name.replace(/'/g, "''")}'`;
}

/**
 * Walk a formula and let `fn` rewrite each reference. `fn` returns the replacement text
 * (including any sheet prefix) or null to keep the original. String literals and function
 * names are skipped.
 */
export function transformRefs(formula: string, formulaSheet: string, fn: (ref: Ref, raw: string) => string | null): string {
  let out = '';
  let i = 0;
  const n = formula.length;
  while (i < n) {
    const ch = formula[i];
    if (ch === '"') {
      // string literal with "" escapes
      let j = i + 1;
      while (j < n) {
        if (formula[j] === '"') {
          if (formula[j + 1] === '"') j += 2;
          else break;
        } else j++;
      }
      out += formula.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === '[') {
      // external workbook reference like [1]Sheet!A1 — leave untouched up to the closing bracket
      const j = formula.indexOf(']', i);
      const end = j < 0 ? n : j + 1;
      IDENT_RE.lastIndex = end;
      const m = IDENT_RE.exec(formula);
      let stop = m && m.index === end ? end + m[0].length : end;
      if (formula[stop] === '!') {
        stop++;
        IDENT_RE.lastIndex = stop;
        const m2 = IDENT_RE.exec(formula);
        if (m2 && m2.index === stop) stop += m2[0].length;
      }
      out += formula.slice(i, stop);
      i = stop;
      continue;
    }
    const prev = i > 0 ? formula[i - 1] : '';
    const startsToken = /[A-Za-z_$'\dÀ-￿]/.test(ch) && !/[\w.$À-￿]/.test(prev);
    if (startsToken) {
      REF_RE.lastIndex = i;
      const m = REF_RE.exec(formula);
      if (m && m.index === i) {
        const end = i + m[0].length;
        const next = formula[end] ?? '';
        if (next !== '(' && !/[\w.$!À-￿]/.test(next)) {
          const [aRaw, bRaw] = m[2].split(':');
          const a = parseEndpoint(aRaw);
          const b = bRaw !== undefined ? parseEndpoint(bRaw) : undefined;
          if (a && b !== null) {
            const prefix = m[1] ? `${m[1]}!` : '';
            const ref: Ref = { sheet: m[1] ? unquoteSheet(m[1]) : formulaSheet, prefix, a, b: b ?? undefined };
            const rep = fn(ref, m[0]);
            out += rep ?? m[0];
            i = end;
            continue;
          }
        }
      }
      // not a reference: consume the whole identifier/number so we don't match inside it
      IDENT_RE.lastIndex = i;
      const id = IDENT_RE.exec(formula);
      const len = id && id.index === i ? id[0].length : 1;
      out += formula.slice(i, i + len);
      i += len;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function sameSheet(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function formatRef(ref: Ref): string {
  return ref.prefix + formatEndpoint(ref.a) + (ref.b ? `:${formatEndpoint(ref.b)}` : '');
}

type Axis = 'row' | 'col';

/**
 * Shift references to `targetSheet` after inserting (count > 0) or deleting (count < 0)
 * rows/columns starting at 0-based index `at`.
 */
export function shiftFormula(
  formula: string,
  formulaSheet: string,
  targetSheet: string,
  axis: Axis,
  at: number,
  count: number,
): string {
  const max = axis === 'row' ? MAX_ROWS : MAX_COLS;
  return transformRefs(formula, formulaSheet, (ref) => {
    if (!sameSheet(ref.sheet, targetSheet)) return null;
    const a = { ...ref.a };
    const b = ref.b ? { ...ref.b } : undefined;
    const get = (e: Endpoint) => e[axis];
    const set = (e: Endpoint, v: number) => {
      e[axis] = v;
    };
    if (get(a) === undefined) return null; // e.g. column range when shifting rows
    let changed = false;
    if (count > 0) {
      for (const e of b ? [a, b] : [a]) {
        const v = get(e)!;
        if (v >= at) {
          if (v + count >= max) return '#REF!';
          set(e, v + count);
          changed = true;
        }
      }
    } else {
      const del = -count;
      const lo = get(a)!;
      const hi = b ? get(b)! : lo;
      const loN = Math.min(lo, hi);
      const hiN = Math.max(lo, hi);
      if (loN >= at && hiN < at + del) return '#REF!';
      const mapLo = loN < at ? loN : loN >= at + del ? loN - del : at;
      const mapHi = hiN < at ? hiN : hiN >= at + del ? hiN - del : at - 1;
      if (!b) {
        set(a, mapLo);
      } else if (lo <= hi) {
        set(a, mapLo);
        set(b, mapHi);
      } else {
        set(a, mapHi);
        set(b, mapLo);
      }
      changed = mapLo !== loN || mapHi !== hiN;
    }
    return changed ? formatRef({ ...ref, a, b }) : null;
  });
}

/** Update references after a sheet rename. */
export function renameSheetInFormula(formula: string, formulaSheet: string, oldName: string, newName: string): string {
  return transformRefs(formula, formulaSheet, (ref, raw) => {
    if (!ref.prefix || !sameSheet(ref.sheet, oldName)) return null;
    return `${quoteSheet(newName)}!${raw.slice(ref.prefix.length)}`;
  });
}

/** Replace references to a deleted sheet with #REF!. */
export function invalidateSheetInFormula(formula: string, formulaSheet: string, deletedName: string): string {
  return transformRefs(formula, formulaSheet, (ref) => {
    if (!ref.prefix || !sameSheet(ref.sheet, deletedName)) return null;
    return '#REF!';
  });
}

/** For duplicated sheets, qualified self-references stay pointing at the original. Unqualified refs follow the copy. */
export function formulaRefersToSheet(formula: string, formulaSheet: string, sheetName: string): boolean {
  let found = false;
  transformRefs(formula, formulaSheet, (ref) => {
    if (sameSheet(ref.sheet, sheetName)) found = true;
    return null;
  });
  return found;
}
