// Standalone, self-contained HTML export. Content is sanitized and the document carries a
// restrictive CSP so even a tampered export cannot run scripts.

import { renderMarkdown } from './parse';
import { escapeHtml } from './sanitize';

export const DOCUMENT_CSS = `
  :root { color-scheme: light; }
  body { margin: 0; background: #ffffff; color: #1f2328; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
  .gm-doc { max-width: 860px; margin: 0 auto; padding: 32px 24px 64px; }
  .gm-doc h1, .gm-doc h2, .gm-doc h3, .gm-doc h4, .gm-doc h5, .gm-doc h6 { line-height: 1.25; margin: 1.4em 0 0.5em; font-weight: 650; break-after: avoid; page-break-after: avoid; }
  .gm-doc h1 { font-size: 2em; border-bottom: 1px solid #d0d7de; padding-bottom: .3em; }
  .gm-doc h2 { font-size: 1.5em; border-bottom: 1px solid #d0d7de; padding-bottom: .3em; }
  .gm-doc h3 { font-size: 1.25em; } .gm-doc h4 { font-size: 1em; } .gm-doc h5 { font-size: .875em; } .gm-doc h6 { font-size: .85em; color: #59636e; }
  .gm-doc p, .gm-doc ul, .gm-doc ol, .gm-doc blockquote, .gm-doc pre, .gm-doc table { margin: 0 0 1em; }
  .gm-doc a { color: #0969da; }
  .gm-doc blockquote { margin-left: 0; padding: .25em 1em; color: #444c56; border-left: 4px solid #8c959f; background: #f6f8fa; }
  .gm-doc code { font: .875em/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #eff1f3; padding: .15em .35em; border-radius: 4px; }
  .gm-doc pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 12px 16px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
  .gm-doc pre code { background: none; padding: 0; font-size: .85em; }
  .gm-doc table { border-collapse: collapse; width: auto; max-width: 100%; }
  .gm-doc th, .gm-doc td { border: 1px solid #b6bec8; padding: 6px 12px; vertical-align: top; }
  .gm-doc th { background: #eef1f4; font-weight: 600; }
  .gm-doc tr { break-inside: avoid; page-break-inside: avoid; }
  .gm-doc img { max-width: 100%; }
  .gm-doc hr { border: 0; border-top: 2px solid #d0d7de; margin: 1.5em 0; }
  .gm-doc ul[data-type="taskList"] { list-style: none; padding-left: 1.2em; }
  .gm-doc li[data-type="taskItem"] { position: relative; }
  .gm-doc li[data-type="taskItem"]::before { content: "☐"; position: absolute; left: -1.3em; }
  .gm-doc li[data-type="taskItem"][data-checked="true"]::before { content: "☑"; }
  .gm-doc li[data-type="taskItem"] > p { margin: 0; }
  .gm-doc span[style] { -webkit-print-color-adjust: exact; print-color-adjust: exact; border-radius: 2px; }
  @media print {
    body { background: #fff; }
    .gm-doc { max-width: none; padding: 0; }
    .gm-doc a { color: inherit; }
  }
`;

/** Light code-highlighting theme (GitHub-like) for exports and print. */
export const HLJS_CSS = `
  .hljs { color: #1f2328; }
  .hljs-comment, .hljs-quote { color: #59636e; font-style: italic; }
  .hljs-keyword, .hljs-selector-tag, .hljs-type, .hljs-doctag, .hljs-template-tag { color: #cf222e; }
  .hljs-string, .hljs-regexp, .hljs-meta .hljs-string, .hljs-char.escape_ { color: #0a3069; }
  .hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable, .hljs-attr, .hljs-attribute, .hljs-operator { color: #0550ae; }
  .hljs-title, .hljs-title.class_, .hljs-title.function_, .hljs-section { color: #8250df; }
  .hljs-built_in, .hljs-symbol, .hljs-name, .hljs-selector-id, .hljs-selector-class { color: #953800; }
  .hljs-meta { color: #1f2328; font-weight: 600; }
  .hljs-addition { color: #116329; background: #dafbe1; }
  .hljs-deletion { color: #82071e; background: #ffebe9; }
  .hljs-emphasis { font-style: italic; } .hljs-strong { font-weight: 700; }
`;

export function documentTitle(markdown: string, fallback: string): string {
  const m = /^#{1,6}\s+(.+?)\s*#*\s*$/m.exec(markdown);
  return (m ? m[1].replace(/[*_`~[\]]/g, '') : fallback).slice(0, 200);
}

export function buildStandaloneHtml(markdown: string, title: string): { html: string; removed: string[] } {
  const { html: body, removed } = renderMarkdown(markdown, { highlight: true });
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'">
<meta name="generator" content="GridMark">
<title>${escapeHtml(title)}</title>
<style>${DOCUMENT_CSS}
${HLJS_CSS}</style>
</head>
<body>
<main class="gm-doc">
${body}
</main>
</body>
</html>
`;
  return { html, removed };
}
