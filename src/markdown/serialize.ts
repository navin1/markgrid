// ProseMirror/TipTap JSON → Markdown.
//
// Representation of GridMark-specific formatting in saved Markdown:
//   text color      → <span style="color: #rrggbb">text</span>
//   highlight       → <span style="background-color: #rrggbb">text</span>
//   both            → <span style="color: #rrggbb; background-color: #rrggbb">text</span>
//   underline       → <u>text</u>
// Everything else uses CommonMark/GFM syntax. Top-level blocks that were not edited are
// emitted byte-for-byte from the original source (see PreserveMap).

import { cssColorToHex } from '../sheet/colors';

export interface PMMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: PMMark[];
}

// ---------- preservation of unedited blocks ----------

export interface PreserveMap {
  source: string;
  blocks: { key: string; start: number; end: number }[];
}

export function nodeKey(node: PMNode): string {
  return JSON.stringify(node);
}

/**
 * Pair each top-level block of `source` (line ranges from markdown-it) with the corresponding
 * top-level node of the parsed document. Returns null when they don't line up 1:1 (e.g. raw
 * HTML blocks that sanitized away), in which case edits re-serialize the whole document.
 */
export function buildPreserveMap(source: string, blocks: { start: number; end: number }[], doc: PMNode): PreserveMap | null {
  const nodes = trimTrailingEmpty(doc.content ?? []);
  if (nodes.length !== blocks.length) return null;
  return { source, blocks: blocks.map((b, i) => ({ ...b, key: nodeKey(nodes[i]) })) };
}

function isEmptyParagraph(n: PMNode) {
  return n.type === 'paragraph' && !(n.content && n.content.length);
}

function trimTrailingEmpty(nodes: PMNode[]): PMNode[] {
  let end = nodes.length;
  while (end > 0 && isEmptyParagraph(nodes[end - 1])) end--;
  return nodes.slice(0, end);
}

// ---------- escaping ----------

function escapeText(text: string, atLineStart: boolean, inTable: boolean): string {
  let s = text.replace(/\\/g, '\\\\').replace(/([*`[\]])/g, '\\$1');
  // underscores only matter at word boundaries
  s = s.replace(/_/g, (_m, off: number, str: string) => {
    const prev = str[off - 1] ?? '';
    const next = str[off + 1] ?? '';
    return /[\p{L}\p{N}]/u.test(prev) && /[\p{L}\p{N}]/u.test(next) ? '_' : '\\_';
  });
  s = s.replace(/~(?=~)|(?<=~)~/g, '\\~');
  s = s.replace(/<(?=[A-Za-z/!?])/g, '\\<');
  s = s.replace(/&(?=#?\w+;)/g, '\\&');
  if (inTable) s = s.replace(/\|/g, '\\|');
  if (atLineStart) {
    s = s
      .replace(/^(#{1,6})(?=\s|$)/, '\\$1')
      .replace(/^>/, '\\>')
      .replace(/^([+-])(?=\s)/, '\\$1')
      .replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2')
      .replace(/^(=+|-{3,})\s*$/, (m) => `\\${m}`);
  }
  return s;
}

// ---------- inline ----------

const MARK_RANK: Record<string, number> = { link: 0, textStyle: 1, bold: 2, italic: 3, underline: 4, strike: 5, code: 6 };

function sameMark(a: PMMark, b: PMMark) {
  return a.type === b.type && JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {});
}

function spanStyle(attrs: Record<string, unknown> = {}): string {
  const parts: string[] = [];
  const color = typeof attrs.color === 'string' ? cssColorToHex(attrs.color) : null;
  const bg = typeof attrs.backgroundColor === 'string' ? cssColorToHex(attrs.backgroundColor) : null;
  if (color) parts.push(`color: ${color}`);
  if (bg) parts.push(`background-color: ${bg}`);
  return parts.join('; ');
}

function relevantMarks(marks: PMMark[] = []): PMMark[] {
  return marks
    .filter((m) => m.type in MARK_RANK && (m.type !== 'textStyle' || spanStyle(m.attrs) !== ''))
    .sort((a, b) => MARK_RANK[a.type] - MARK_RANK[b.type]);
}

function linkDestination(href: string): string {
  if (/[\s()<>]/.test(href)) return `<${href.replace(/</g, '%3C').replace(/>/g, '%3E')}>`;
  return href;
}

function openMark(m: PMMark): string {
  switch (m.type) {
    case 'bold':
      return '**';
    case 'italic':
      return '*';
    case 'strike':
      return '~~';
    case 'underline':
      return '<u>';
    case 'link':
      return '[';
    case 'textStyle':
      return `<span style="${spanStyle(m.attrs)}">`;
    default:
      return '';
  }
}

function closeMark(m: PMMark): string {
  switch (m.type) {
    case 'bold':
      return '**';
    case 'italic':
      return '*';
    case 'strike':
      return '~~';
    case 'underline':
      return '</u>';
    case 'link': {
      const href = String(m.attrs?.href ?? '');
      const title = m.attrs?.title ? ` "${String(m.attrs.title).replace(/"/g, '\\"')}"` : '';
      return `](${linkDestination(href)}${title})`;
    }
    case 'textStyle':
      return '</span>';
    default:
      return '';
  }
}

function inlineCode(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = text.startsWith('`') || text.endsWith('`') || (/^ .* $/.test(text) && text.trim() !== '') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

export function serializeInline(nodes: PMNode[] = [], ctx: { inTable?: boolean } = {}): string {
  let out = '';
  const active: PMMark[] = [];
  let pendingWs = '';
  let atLineStart = true;

  const closeTo = (keep: number) => {
    while (active.length > keep) out += closeMark(active.pop()!);
  };

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const marks = relevantMarks(node.marks);
    let keep = 0;
    while (keep < active.length && keep < marks.length && sameMark(active[keep], marks[keep])) keep++;

    if (node.type === 'hardBreak') {
      closeTo(keep);
      out += pendingWs;
      pendingWs = '';
      out += ctx.inTable ? '<br>' : '\\\n';
      atLineStart = !ctx.inTable;
      continue;
    }
    if (node.type === 'image') {
      closeTo(keep);
      out += pendingWs;
      pendingWs = '';
      for (const m of marks.slice(keep)) {
        out += openMark(m);
        active.push(m);
      }
      const alt = String(node.attrs?.alt ?? '').replace(/([[\]\\])/g, '\\$1');
      const title = node.attrs?.title ? ` "${String(node.attrs.title).replace(/"/g, '\\"')}"` : '';
      out += `![${alt}](${linkDestination(String(node.attrs?.src ?? ''))}${title})`;
      atLineStart = false;
      continue;
    }
    if (node.type !== 'text') continue;

    const text = node.text ?? '';
    const isCode = marks.some((m) => m.type === 'code');
    const lead = isCode ? '' : (/^\s+/.exec(text)?.[0] ?? '');
    const trail = isCode ? '' : (/\s+$/.exec(text.slice(lead.length))?.[0] ?? '');
    const core = text.slice(lead.length, text.length - trail.length);

    if (!core) {
      // whitespace-only node: keep it inside marks that continue, otherwise plain
      closeTo(keep);
      pendingWs += text;
      continue;
    }

    closeTo(keep);
    out += pendingWs + lead;
    pendingWs = '';
    for (const m of marks.slice(keep)) {
      if (m.type === 'code') continue;
      out += openMark(m);
      active.push(m);
    }
    if (isCode) {
      out += inlineCode(core);
    } else {
      out += escapeText(core, atLineStart && out.endsWith('\n') ? true : atLineStart && !/\S/.test(out), !!ctx.inTable);
    }
    atLineStart = false;
    pendingWs = trail;
  }
  closeTo(0);
  out += pendingWs;
  return out;
}

// ---------- blocks ----------

interface BlockCtx {
  preserve?: PreserveMap | null;
}

function codeBlock(node: PMNode): string {
  const text = (node.content ?? []).map((n) => n.text ?? '').join('');
  const runs = text.match(/^`{3,}/gm) ?? [];
  const fence = '`'.repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
  const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
  return `${fence}${lang}\n${text}${text.endsWith('\n') || !text ? '' : '\n'}${fence}`;
}

function indentLines(text: string, indent: string): string {
  return text
    .split('\n')
    .map((l, i) => (i === 0 || l === '' ? l : indent + l))
    .join('\n');
}

function listItemBody(item: PMNode): { text: string; loose: boolean } {
  const children = item.content ?? [];
  const parts: string[] = [];
  let loose = false;
  children.forEach((child, i) => {
    const s = serializeBlock(child, {});
    if (i > 0) {
      const isList = /List$/.test(child.type);
      if (!isList) loose = true;
      parts.push(isList ? '\n' : '\n\n');
    }
    parts.push(s);
  });
  return { text: parts.join(''), loose };
}

function list(node: PMNode): string {
  const items = node.content ?? [];
  const start = typeof node.attrs?.start === 'number' ? node.attrs.start : 1;
  let loose = false;
  const rendered = items.map((item, i) => {
    let marker: string;
    if (node.type === 'orderedList') marker = `${start + i}.`;
    else if (node.type === 'taskList') marker = `- [${item.attrs?.checked ? 'x' : ' '}]`;
    else marker = '-';
    const indent = ' '.repeat(node.type === 'taskList' ? 2 : marker.length + 1);
    const body = listItemBody(item);
    if (body.loose) loose = true;
    const text = indentLines(body.text, indent);
    return text ? `${marker} ${text}` : marker;
  });
  return rendered.join(loose ? '\n\n' : '\n');
}

function tableCellText(cell: PMNode): string {
  const paras = (cell.content ?? []).map((p) => (p.type === 'paragraph' || p.type === 'heading' ? serializeInline(p.content, { inTable: true }) : serializeBlock(p, {}).replace(/\n/g, ' ')));
  return paras.join('<br>').replace(/\n/g, ' ');
}

function table(node: PMNode): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).flatMap((cell) => {
      const text = tableCellText(cell);
      const span = Math.max(1, Number(cell.attrs?.colspan ?? 1));
      return [text, ...Array<string>(span - 1).fill('')];
    }),
  );
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const aligns = (node.content?.[0]?.content ?? []).flatMap((cell) => {
    const span = Math.max(1, Number(cell.attrs?.colspan ?? 1));
    return Array<unknown>(span).fill(cell.attrs?.align ?? null);
  });
  const norm = rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')]);
  const colW = Array.from({ length: width }, (_, c) => Math.max(3, ...norm.map((r) => [...r[c]].length)));
  const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - [...s].length));
  const line = (r: string[]) => `| ${r.map((s, c) => pad(s, colW[c])).join(' | ')} |`;
  const sep = `| ${colW
    .map((w, c) => {
      const a = aligns[c];
      if (a === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
      if (a === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
      if (a === 'left') return `:${'-'.repeat(Math.max(2, w - 1))}`;
      return '-'.repeat(w);
    })
    .join(' | ')} |`;
  return [line(norm[0]), sep, ...norm.slice(1).map(line)].join('\n');
}

export function serializeBlock(node: PMNode, ctx: BlockCtx): string {
  switch (node.type) {
    case 'paragraph':
      return serializeInline(node.content);
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      const inner = serializeInline((node.content ?? []).map((n) => (n.type === 'hardBreak' ? { type: 'text', text: ' ', marks: n.marks } : n)));
      return `${'#'.repeat(level)} ${inner}`.trimEnd();
    }
    case 'blockquote': {
      const inner = serializeBlocks(node.content ?? [], { ...ctx, preserve: null });
      return inner
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return list(node);
    case 'codeBlock':
      return codeBlock(node);
    case 'horizontalRule':
      return '---';
    case 'table':
      return table(node);
    case 'image':
      return serializeInline([node]);
    default:
      // Unknown nodes: serialize children so text is never lost.
      return node.content ? serializeBlocks(node.content, { ...ctx, preserve: null }) : (node.text ?? '');
  }
}

/** Text between source blocks i-1 and i (i = 0: before the first block; i = n: after the last). */
function gapText(pm: PreserveMap, i: number): string {
  const start = i === 0 ? 0 : pm.blocks[i - 1].end;
  const end = i < pm.blocks.length ? pm.blocks[i].start : pm.source.length;
  return pm.source.slice(start, end);
}

function serializeBlocks(nodes: PMNode[], ctx: BlockCtx): string {
  const parts: string[] = [];
  let prevPreserved = -1;
  let cursor = 0;
  const pm = ctx.preserve;
  const emittedGaps = new Set<number>();
  for (const node of trimTrailingEmpty(nodes)) {
    let emitted: string | null = null;
    let matched = -1;
    if (pm) {
      const key = nodeKey(node);
      for (let i = cursor; i < pm.blocks.length; i++) {
        if (pm.blocks[i].key === key) {
          matched = i;
          break;
        }
      }
      if (matched >= 0) {
        const b = pm.blocks[matched];
        emitted = pm.source.slice(b.start, b.end);
        cursor = matched + 1;
      }
    }
    if (emitted === null) emitted = serializeBlock(node, ctx);

    if (parts.length) {
      if (matched >= 0 && prevPreserved >= 0 && matched === prevPreserved + 1) {
        // keep the original spacing (and anything between blocks, e.g. link reference definitions)
        parts.push(gapText(pm!, matched));
        emittedGaps.add(matched);
      } else {
        parts.push('\n\n');
      }
    }
    parts.push(emitted);
    prevPreserved = matched;
  }
  if (pm) {
    // Non-blank text between blocks that was not emitted (link reference definitions, HTML
    // comments) is position-independent: keep it at the end rather than dropping it.
    const orphans: string[] = [];
    for (let i = 0; i <= pm.blocks.length; i++) {
      if (emittedGaps.has(i)) continue;
      const g = gapText(pm, i).trim();
      if (g) orphans.push(g);
    }
    if (orphans.length) parts.push((parts.length ? '\n\n' : '') + orphans.join('\n\n'));
  }
  return parts.join('');
}

export function serializeDoc(doc: PMNode, opts: { preserve?: PreserveMap | null; frontMatter?: string } = {}): string {
  const body = serializeBlocks(doc.content ?? [], { preserve: opts.preserve }).replace(/\s+$/, '');
  const fm = opts.frontMatter ?? '';
  if (!body) return fm;
  return `${fm}${fm && !fm.endsWith('\n') ? '\n' : ''}${fm ? '\n' : ''}${body}\n`;
}
