// Markdown → sanitized HTML (for the visual editor, previews and exports).

import MarkdownItFactory, { type MarkdownIt, type StateCore, type Token } from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import { escapeHtml, sanitizeHtml } from './sanitize';

const FRONT_MATTER_RE = /^(---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/;

export interface SplitMarkdown {
  frontMatter: string;
  body: string;
}

/** Separate YAML front matter (kept verbatim) from the Markdown body. */
export function splitFrontMatter(src: string): SplitMarkdown {
  const m = FRONT_MATTER_RE.exec(src);
  if (!m) return { frontMatter: '', body: src };
  return { frontMatter: m[1], body: src.slice(m[1].length).replace(/^\r?\n/, '') };
}

/** GitHub-style task lists → TipTap's `ul[data-type=taskList] > li[data-type=taskItem]`. */
function taskListPlugin(md: MarkdownIt) {
  md.core.ruler.after('inline', 'gridmark-task-lists', (state: StateCore) => {
    const tokens = state.tokens;
    const listStack: { open: Token; items: Token[]; allTasks: boolean }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'bullet_list_open' || t.type === 'ordered_list_open') {
        listStack.push({ open: t, items: [], allTasks: t.type === 'bullet_list_open' });
      } else if (t.type === 'bullet_list_close' || t.type === 'ordered_list_close') {
        const list = listStack.pop();
        if (list && list.allTasks && list.items.length) {
          list.open.attrSet('data-type', 'taskList');
          for (const item of list.items) item.attrSet('data-type', 'taskItem');
        } else if (list) {
          // not a pure task list: restore the literal "[ ] " markers
          for (const item of list.items) {
            const marker = item.meta?.gridmarkMarker as string | undefined;
            const inline = item.meta?.gridmarkInline as Token | undefined;
            if (marker && inline) {
              inline.content = marker + inline.content;
              const first = inline.children?.find((c) => c.type === 'text');
              if (first) first.content = marker + first.content;
            }
            item.attrs = (item.attrs ?? []).filter(([k]) => k !== 'data-checked');
          }
        }
      } else if (t.type === 'list_item_open') {
        const list = listStack[listStack.length - 1];
        if (!list) continue;
        const inline = tokens[i + 2];
        const m = tokens[i + 1]?.type === 'paragraph_open' && inline?.type === 'inline' ? /^\[([ xX])\][ \t]+/.exec(inline.content) : null;
        if (m) {
          const first = inline.children?.[0];
          if (first?.type === 'text' && first.content.startsWith(m[0].trimEnd())) {
            inline.content = inline.content.slice(m[0].length);
            first.content = first.content.slice(m[0].length).replace(/^[ \t]+/, '');
            t.attrSet('data-checked', m[1] === ' ' ? 'false' : 'true');
            t.meta = { ...(t.meta ?? {}), gridmarkMarker: m[0], gridmarkInline: inline };
            list.items.push(t);
            continue;
          }
        }
        list.allTasks = false;
        list.items.push(t);
      }
    }
    return true;
  });
}

export function createMarkdownIt(opts: { highlight?: boolean } = {}): MarkdownIt {
  const md = new MarkdownItFactory({ html: true, linkify: false, typographer: false, breaks: false });
  md.use(taskListPlugin);
  if (opts.highlight) {
    md.set({
      highlight(code, lang) {
        const language = lang && hljs.getLanguage(lang) ? lang : null;
        try {
          const body = language ? hljs.highlight(code, { language, ignoreIllegals: true }).value : escapeHtml(code);
          return `<pre><code class="hljs${language ? ` language-${language}` : ''}">${body}</code></pre>`;
        } catch {
          return '';
        }
      },
    });
  }
  return md;
}

let plain: MarkdownIt | null = null;
let highlighted: MarkdownIt | null = null;

export interface RenderResult {
  html: string;
  removed: string[];
  frontMatter: string;
}

/** Render Markdown to sanitized HTML. Never executes or keeps scripts, handlers or unsafe URLs. */
export function renderMarkdown(src: string, opts: { highlight?: boolean } = {}): RenderResult {
  const { frontMatter, body } = splitFrontMatter(src);
  const md = opts.highlight ? (highlighted ??= createMarkdownIt({ highlight: true })) : (plain ??= createMarkdownIt());
  const raw = md.render(body);
  const { html, removed } = sanitizeHtml(raw);
  return { html, removed, frontMatter };
}

/** Line ranges of top-level blocks, used to keep unedited blocks byte-for-byte. */
export function topLevelBlocks(body: string): { start: number; end: number }[] {
  const md = plain ?? (plain = createMarkdownIt());
  const tokens = md.parse(body, {});
  const lineStarts = [0];
  for (let i = 0; i < body.length; i++) if (body[i] === '\n') lineStarts.push(i + 1);
  const offset = (line: number) => (line < lineStarts.length ? lineStarts[line] : body.length);
  const blocks: { start: number; end: number }[] = [];
  for (const t of tokens) {
    if (t.level !== 0 || t.nesting === -1 || !t.map) continue;
    let end = offset(t.map[1]);
    // trim trailing newline(s) belonging to the block
    while (end > 0 && (body[end - 1] === '\n' || body[end - 1] === '\r')) end--;
    blocks.push({ start: offset(t.map[0]), end });
  }
  return blocks;
}
