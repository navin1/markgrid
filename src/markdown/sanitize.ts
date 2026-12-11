// HTML sanitization for rendered Markdown. Only a small, explicit set of tags/attributes is
// allowed; `style` is reduced to the properties GridMark supports (text color and
// background color on spans, text alignment on table cells) with validated color values.

import DOMPurify, { type Config } from 'dompurify';
import { cssColorToHex } from '../sheet/colors';

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 's', 'del', 'strike', 'u',
  'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span',
  'mark', 'sup', 'sub', 'kbd',
];
const ALLOWED_ATTR = ['href', 'title', 'src', 'alt', 'style', 'class', 'data-type', 'data-checked', 'colspan', 'rowspan', 'start'];

const CLASS_RE = /^(?:language-[\w+#.-]+|hljs(?:-[\w-]+)?)$/;

export interface SanitizeResult {
  html: string;
  /** Human-readable names of removed elements/attributes (deduplicated). */
  removed: string[];
}

/** Reduce a style attribute to supported, validated declarations. Returns '' when nothing remains. */
export function filterStyle(style: string, tag: string): string {
  const out: string[] = [];
  for (const decl of style.split(';')) {
    const idx = decl.indexOf(':');
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim();
    if ((tag === 'span' || tag === 'mark') && (prop === 'color' || prop === 'background-color' || prop === 'background')) {
      const hex = cssColorToHex(value);
      if (hex) out.push(`${prop === 'background' ? 'background-color' : prop}: ${hex}`);
    } else if ((tag === 'th' || tag === 'td') && prop === 'text-align' && /^(left|center|right)$/i.test(value)) {
      out.push(`text-align: ${value.toLowerCase()}`);
    }
  }
  return out.join('; ');
}

let hooksInstalled = false;
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    const tag = node.nodeName.toLowerCase();
    if (data.attrName === 'style') {
      const filtered = filterStyle(data.attrValue, tag);
      if (filtered) data.attrValue = filtered;
      else data.keepAttr = false;
    } else if (data.attrName === 'class') {
      const kept = data.attrValue.split(/\s+/).filter((c) => CLASS_RE.test(c));
      if (kept.length) data.attrValue = kept.join(' ');
      else data.keepAttr = false;
    } else if (data.attrName === 'data-type' && !/^(taskList|taskItem)$/.test(data.attrValue)) {
      data.keepAttr = false;
    }
  });
  DOMPurify.addHook('afterSanitizeElements', (node) => {
    // <mark> is represented as a background-color span so it round-trips with the editor.
    if (node.nodeName === 'MARK' && node.parentNode) {
      const el = node as Element;
      const span = el.ownerDocument.createElement('span');
      const style = el.getAttribute('style') ?? '';
      span.setAttribute('style', /background-color/.test(style) ? style : `background-color: #fff59d${style ? `; ${style}` : ''}`);
      while (el.firstChild) span.appendChild(el.firstChild);
      el.parentNode!.replaceChild(span, el);
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName === 'A') {
      node.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
}

const CONFIG: Config = {
  ALLOWED_TAGS,
  ALLOWED_ATTR: [...ALLOWED_ATTR, 'rel'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  KEEP_CONTENT: true,
  FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math', 'template'],
};

const BENIGN_REMOVALS = new Set(['rel']);
// DOMPurify parses into its own document and lists the wrapper elements in `removed` even for
// clean input; they are never part of the rendered output, so they are not worth a warning.
const WRAPPER_ELEMENTS = new Set(['html', 'head', 'body']);

export function sanitizeHtml(html: string): SanitizeResult {
  installHooks();
  const clean = DOMPurify.sanitize(html, CONFIG) as string;
  const removed = new Set<string>();
  for (const r of DOMPurify.removed as Array<{ element?: Element; attribute?: Attr | null }>) {
    if ('attribute' in r && r.attribute) {
      if (!BENIGN_REMOVALS.has(r.attribute.name)) removed.add(`${r.attribute.name} attribute`);
    } else if (r.element) {
      const n = r.element.nodeName.toLowerCase();
      if (n !== '#text' && n !== '#comment' && !WRAPPER_ELEMENTS.has(n)) removed.add(`<${n}>`);
    }
  }
  return { html: clean, removed: [...removed] };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
