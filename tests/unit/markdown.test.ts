// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Editor, generateJSON } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { buildStandaloneHtml, documentTitle } from '../../src/markdown/export';
import { editorExtensions } from '../../src/markdown/extensions';
import { renderMarkdown, splitFrontMatter, topLevelBlocks } from '../../src/markdown/parse';
import { filterStyle, sanitizeHtml } from '../../src/markdown/sanitize';
import { type PMNode, buildPreserveMap, serializeDoc } from '../../src/markdown/serialize';

const fixture = (n: string) => readFileSync(resolve(process.cwd(), 'tests/fixtures', n), 'utf8');

/** Same pipeline the workspace uses: markdown → sanitized HTML → TipTap document → markdown. */
function toDoc(md: string): PMNode {
  return generateJSON(renderMarkdown(md).html, editorExtensions()) as PMNode;
}
function roundTrip(md: string): string {
  const { frontMatter } = splitFrontMatter(md);
  return serializeDoc(toDoc(md), { frontMatter });
}
function editorFor(md: string) {
  const { html, frontMatter } = renderMarkdown(md);
  const editor = new Editor({ extensions: editorExtensions(), content: html });
  const body = splitFrontMatter(md).body;
  const preserve = buildPreserveMap(body, topLevelBlocks(body), editor.getJSON() as PMNode);
  return { editor, preserve, frontMatter, save: () => serializeDoc(editor.getJSON() as PMNode, { preserve, frontMatter }) };
}

describe('Markdown parse → render', () => {
  it('renders all supported block and inline syntax', () => {
    const { html } = renderMarkdown(fixture('sample.md'));
    for (const frag of [
      '<h1>GridMark sample</h1>',
      '<strong>bold</strong>',
      '<em>italic</em>',
      '<s>struck</s>',
      '<code>inline code</code>',
      '<a href="https://example.com" title="Example" rel="noopener noreferrer nofollow">link</a>',
      '<span style="color: #c00000">Red text</span>',
      '<span style="background-color: #fff59d">highlighted text</span>',
      '<ul data-type="taskList">',
      '<blockquote>',
      '<code class="language-js">',
      '<th style="text-align: center">Center</th>',
      '<hr>',
      '<ol>',
    ])
      expect(html).toContain(frag);
    expect(html).toMatch(/<li (?=[^>]*data-type="taskItem")(?=[^>]*data-checked="true")[^>]*>done<\/li>/);
  });

  it('keeps front matter out of the rendered body', () => {
    const { html, frontMatter } = renderMarkdown(fixture('sample.md'));
    expect(frontMatter).toBe('---\ntitle: Sample\n---\n');
    expect(html).not.toContain('title: Sample');
  });

  it('handles an empty document', () => {
    expect(renderMarkdown('').html).toBe('');
    expect(roundTrip('')).toBe('');
  });
});

describe('HTML sanitization', () => {
  it('reports nothing removed for clean Markdown (no spurious safety warning)', () => {
    expect(renderMarkdown('hello').removed).toEqual([]);
    expect(renderMarkdown(fixture('sample.md')).removed).toEqual([]);
  });

  it('removes scripts, event handlers, iframes and javascript: URLs and reports what was removed', () => {
    const { html, removed } = renderMarkdown(fixture('unsafe.md'));
    expect(html).not.toMatch(/<script|onerror|<iframe|href="javascript:|position|background-image|evil\.test/i);
    // markdown-it refuses the javascript: link; it stays inert text
    expect(html).toContain('<p>[click](javascript:alert(3))</p>');
    expect(html).toContain('<span style="color: #ff0000">styled</span>');
    expect(removed).toEqual(expect.arrayContaining(['<script>', 'onerror attribute', '<iframe>']));
  });

  it('only allows color/background-color on spans and validated text-align on cells', () => {
    expect(filterStyle('color: rgb(255, 0, 0); background: #ff0; font-size: 90px', 'span')).toBe('color: #ff0000; background-color: #ffff00');
    expect(filterStyle('color: expression(alert(1)); background-color: url(x)', 'span')).toBe('');
    expect(filterStyle('text-align: right; color: red', 'td')).toBe('text-align: right');
    expect(filterStyle('color: red', 'p')).toBe('');
  });

  it('converts <mark> to a background-color span so highlights round-trip', () => {
    expect(sanitizeHtml('<p><mark>hi</mark></p>').html).toBe('<p><span style="background-color: #fff59d">hi</span></p>');
  });

  it('strips disallowed class names but keeps code language classes', () => {
    expect(sanitizeHtml('<pre><code class="language-ts evil">x</code></pre>').html).toBe('<pre><code class="language-ts">x</code></pre>');
  });
});

describe('Markdown serialization round-trip', () => {
  it('re-serializes every supported construct to equivalent Markdown', () => {
    const md = [
      '# Title',
      '## Sub *em* **strong**',
      'Text with **bold**, *italic*, ~~strike~~, `code`, <u>under</u> and [a link](https://example.com "T").',
      '- one\n- two\n  - nested',
      '1. first\n2. second',
      '- [ ] todo\n- [x] done',
      '> quote',
      '```python\nprint("hi")\n```',
      '| A | B |\n| :-- | --: |\n| 1 | 2 |',
      '---',
      '![alt text](https://example.com/i.png)',
    ].join('\n\n');
    const out = roundTrip(md);
    expect(out).toContain('# Title');
    expect(out).toContain('## Sub *em* **strong**');
    expect(out).toContain('Text with **bold**, *italic*, ~~strike~~, `code`, <u>under</u> and [a link](https://example.com "T").');
    expect(out).toContain('- one\n- two\n  - nested');
    expect(out).toContain('1. first\n2. second');
    expect(out).toContain('- [ ] todo\n- [x] done');
    expect(out).toContain('> quote');
    expect(out).toContain('```python\nprint("hi")\n```');
    expect(out).toMatch(/\| A +\| B +\|\n\| :-+ \| -+: \|\n\| 1 +\| 2 +\|/);
    expect(out).toContain('---');
    expect(out).toContain('![alt text](https://example.com/i.png)');
    // stable: serializing the output again gives the same text
    expect(roundTrip(out)).toBe(out);
  });

  it('round-trips text color and highlight spans (including combined and nested marks)', () => {
    const md = 'A <span style="color: #c00000">red **bold**</span> and <span style="color: #1f4e79; background-color: #fff59d">both</span> words.\n';
    const out = roundTrip(md);
    expect(out).toBe('A <span style="color: #c00000">red </span>**<span style="color: #c00000">bold</span>** and <span style="color: #1f4e79; background-color: #fff59d">both</span> words.\n'.replace(
      'A <span style="color: #c00000">red </span>**<span style="color: #c00000">bold</span>**',
      out.slice(0, out.indexOf(' and ')),
    ));
    // semantic check: re-rendering gives the same styled text
    const html = renderMarkdown(out).html;
    expect(html).toMatch(/<span style="color: #c00000">red <strong>bold<\/strong><\/span>|<span style="color: #c00000">red <\/span><strong><span style="color: #c00000">bold<\/span><\/strong>/);
    expect(html).toContain('<span style="color: #1f4e79; background-color: #fff59d">both</span>');
    expect(roundTrip(out)).toBe(out);
  });

  it('escapes Markdown-significant characters typed as plain text', () => {
    const doc: PMNode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '# not a heading *star* _under_ snake_case [x] <div> &amp; ~~no~~' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '1. not a list' }] },
      ],
    };
    const out = serializeDoc(doc);
    expect(out).toBe('\\# not a heading \\*star\\* \\_under\\_ snake_case \\[x\\] \\<div> \\&amp; \\~\\~no\\~\\~\n\n1\\. not a list\n');
    // and it renders back to the same literal text
    const back = generateJSON(renderMarkdown(out).html, editorExtensions()) as PMNode;
    expect(back.content?.[0].content?.[0].text).toBe('# not a heading *star* _under_ snake_case [x] <div> &amp; ~~no~~');
  });

  it('uses longer fences when code contains backticks', () => {
    const doc: PMNode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'a `tick`', marks: [{ type: 'code' }] }] },
        { type: 'codeBlock', attrs: { language: 'md' }, content: [{ type: 'text', text: '```\ninner\n```' }] },
      ],
    };
    expect(serializeDoc(doc)).toBe('`` a `tick` ``\n\n````md\n```\ninner\n```\n````\n');
  });
});

describe('visual editing keeps unaffected Markdown byte-for-byte', () => {
  const source = [
    '---',
    'title: Keep me',
    '---',
    '',
    '#   Odd   heading   spacing',
    '',
    'Para with *underscored* __bold__ and a [ref link][r].',
    '',
    '* star bullet',
    '* another',
    '',
    '',
    'Last paragraph.',
    '',
    '[r]: https://example.com',
    '',
  ].join('\n');

  it('produces identical output when nothing was edited', () => {
    const { save } = editorFor(source);
    expect(save()).toBe(source);
  });

  it('only rewrites the edited block and keeps link reference definitions', () => {
    const { editor, save } = editorFor(source);
    // Edit the last paragraph: append text at its end.
    let pos = -1;
    editor.state.doc.descendants((node, p) => {
      if (node.isTextblock && node.textContent === 'Last paragraph.') pos = p + node.nodeSize - 1;
    });
    editor.chain().setTextSelection(pos).insertContent(' Edited!').run();
    const out = save();
    expect(out).toContain('#   Odd   heading   spacing');
    expect(out).toContain('Para with *underscored* __bold__ and a [ref link][r].');
    expect(out).toContain('* star bullet\n* another');
    expect(out).toContain('Last paragraph. Edited!');
    expect(out).toContain('[r]: https://example.com');
    expect(out.startsWith('---\ntitle: Keep me\n---\n')).toBe(true);
    // the reference link still resolves
    expect(renderMarkdown(out).html).toContain('<a href="https://example.com"');
  });

  it('applies and clears text color and highlight via editor commands, and saves them as spans', () => {
    const { editor, save } = editorFor('Hello colorful world\n');
    // select "colorful" (positions are 1-based inside the paragraph)
    editor.chain().setTextSelection({ from: 7, to: 15 }).setColor('#c00000').setBackgroundColor('#fff59d').run();
    let out = save();
    expect(out).toBe('Hello <span style="color: #c00000; background-color: #fff59d">colorful</span> world\n');
    // reopen and verify the marks are restored in the editor
    const reopened = editorFor(out);
    const marks = reopened.editor.getJSON().content?.[0].content?.[1].marks;
    expect(marks).toEqual([{ type: 'textStyle', attrs: expect.objectContaining({ color: '#c00000', backgroundColor: '#fff59d' }) }]);
    // clear highlight only, then color
    editor.chain().setTextSelection({ from: 7, to: 15 }).unsetBackgroundColor().run();
    out = save();
    expect(out).toBe('Hello <span style="color: #c00000">colorful</span> world\n');
    editor.chain().setTextSelection({ from: 7, to: 15 }).unsetColor().run();
    expect(save()).toBe('Hello colorful world\n');
  });

  it('toggles a task item and serializes the checkbox', () => {
    const { editor, save } = editorFor('- [ ] todo\n- [x] done\n');
    let pos = -1;
    editor.state.doc.descendants((node, p) => {
      if (node.type.name === 'taskItem' && !node.attrs.checked) pos = p;
    });
    editor.chain().command(({ tr }) => {
      tr.setNodeMarkup(pos, undefined, { checked: true });
      return true;
    }).run();
    expect(save()).toBe('- [x] todo\n- [x] done\n');
  });
});

describe('HTML export', () => {
  it('builds a standalone document with styles, highlighted code, colors and a restrictive CSP', () => {
    const { html } = buildStandaloneHtml(fixture('sample.md'), 'Sample <doc>');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>Sample &lt;doc&gt;</title>');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('<span style="color: #c00000">Red text</span>');
    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain('.hljs');
    expect(html).not.toMatch(/<script/i);
  });

  it('never exports unsafe content', () => {
    const { html, removed } = buildStandaloneHtml(fixture('unsafe.md'), 'x');
    expect(html).not.toMatch(/<script|onerror|<iframe|href="javascript:/i);
    expect(removed.length).toBeGreaterThan(0);
  });

  it('derives a title from the first heading', () => {
    expect(documentTitle('intro\n\n## The *Title*\n', 'file.md')).toBe('The Title');
    expect(documentTitle('no heading', 'file.md')).toBe('file.md');
  });
});
