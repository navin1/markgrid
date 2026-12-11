import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ColorPicker } from '../components/ColorPicker';
import { MOD, Sep, ToolButton } from '../components/ToolButton';
import { editorExtensions } from '../markdown/extensions';
import { renderMarkdown, splitFrontMatter, topLevelBlocks } from '../markdown/parse';
import { type PMNode, type PreserveMap, buildPreserveMap, serializeDoc } from '../markdown/serialize';
import { PRESET_FILL_COLORS, PRESET_TEXT_COLORS, cssColorToHex } from '../sheet/colors';
import { promptDialog } from './dialogs';
import { mdFlush } from './registry';
import { type MarkdownDoc, useStore } from './store';

const SERIALIZE_DELAY = 250;

function validateHref(v: string): string | null {
  if (!v.trim()) return null;
  try {
    const u = new URL(v.trim(), 'https://placeholder.invalid/');
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) return 'Only http(s), mailto and tel links are allowed.';
  } catch {
    return 'Enter a valid URL.';
  }
  return null;
}

export function MarkdownView({ doc, active }: { doc: MarkdownDoc; active: boolean }) {
  const setMarkdown = useStore((s) => s.setMarkdown);
  const updateDoc = useStore((s) => s.updateDoc);
  const preserve = useRef<PreserveMap | null>(null);
  const frontMatter = useRef('');
  const timer = useRef<number | null>(null);
  const loadedRevision = useRef(-1);
  const docRef = useRef(doc);
  docRef.current = doc;

  const initialHtml = useMemo(() => renderMarkdown(doc.markdown).html, []); // eslint-disable-line react-hooks/exhaustive-deps

  const serializeNow = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const ed = editorRef.current;
    if (!ed || docRef.current.mode !== 'visual') return;
    const md = serializeDoc(ed.getJSON() as PMNode, { preserve: preserve.current, frontMatter: frontMatter.current });
    setMarkdown(docRef.current.id, md);
  }, [setMarkdown]);

  const editor = useEditor({
    extensions: editorExtensions(),
    content: initialHtml,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'gm-doc gm-prose',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': `Document ${doc.name}`,
        spellcheck: 'true',
        'data-testid': 'md-editor',
      },
    },
    onUpdate: () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(serializeNow, SERIALIZE_DELAY);
    },
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;

  const rebuildPreserve = useCallback((markdown: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { frontMatter: fm, body } = splitFrontMatter(markdown);
    frontMatter.current = fm;
    preserve.current = buildPreserveMap(body, topLevelBlocks(body), ed.getJSON() as PMNode);
  }, []);

  // Initial load and reloads after raw-mode edits.
  useEffect(() => {
    if (!editor || loadedRevision.current === doc.revision) return;
    if (loadedRevision.current !== -1) {
      // Not undoable: undoing past a raw-mode reload would silently revert the raw edits.
      editor
        .chain()
        .command(({ tr }) => {
          tr.setMeta('addToHistory', false);
          return true;
        })
        .setContent(renderMarkdown(doc.markdown).html, { emitUpdate: false })
        .run();
    }
    loadedRevision.current = doc.revision;
    rebuildPreserve(doc.markdown);
  }, [editor, doc.revision, doc.markdown, rebuildPreserve]);

  useEffect(() => {
    mdFlush.set(doc.id, serializeNow);
    return () => {
      if (mdFlush.get(doc.id) === serializeNow) mdFlush.delete(doc.id);
    };
  }, [doc.id, serializeNow]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;
      const ts = e.getAttributes('textStyle');
      let block = 'p';
      for (let l = 1; l <= 6; l++) if (e.isActive('heading', { level: l })) block = `h${l}`;
      if (e.isActive('codeBlock')) block = 'code';
      return {
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        code: e.isActive('code'),
        link: e.isActive('link'),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        task: e.isActive('taskList'),
        quote: e.isActive('blockquote'),
        inTable: e.isActive('table'),
        block,
        color: typeof ts.color === 'string' ? cssColorToHex(ts.color) : null,
        bg: typeof ts.backgroundColor === 'string' ? cssColorToHex(ts.backgroundColor) : null,
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
      };
    },
  });

  const setMode = (mode: 'visual' | 'raw') => {
    if (mode === doc.mode) return;
    if (mode === 'raw') {
      serializeNow();
      updateDoc(doc.id, { mode: 'raw' });
    } else {
      // reload the visual editor from the (possibly edited) raw text
      updateDoc(doc.id, { mode: 'visual', revision: doc.revision + 1 });
    }
  };

  const chain = () => editor!.chain().focus();
  const editLink = async () => {
    if (!editor) return;
    const prev = (editor.getAttributes('link').href as string | undefined) ?? '';
    const v = await promptDialog('Link', 'URL (leave empty to remove the link)', prev || 'https://', { type: 'url', validate: validateHref, confirmLabel: 'Apply' });
    if (v === null) return;
    if (!v.trim()) chain().extendMarkRange('link').unsetLink().run();
    else chain().extendMarkRange('link').setLink({ href: v.trim() }).run();
  };

  const disabled = doc.mode !== 'visual' || !editor;
  const s = state;

  return (
    <section className="gm-view gm-md-view" hidden={!active} aria-label={`Markdown editor: ${doc.name}`} data-testid="md-view">
      <div className="gm-toolbar" role="toolbar" aria-label="Formatting">
        <div className="gm-segment" role="radiogroup" aria-label="Editing mode">
          <button type="button" role="radio" aria-checked={doc.mode === 'visual'} className={doc.mode === 'visual' ? 'is-on' : ''} onClick={() => setMode('visual')} data-testid="mode-visual">
            Visual
          </button>
          <button type="button" role="radio" aria-checked={doc.mode === 'raw'} className={doc.mode === 'raw' ? 'is-on' : ''} onClick={() => setMode('raw')} data-testid="mode-raw">
            Raw Markdown
          </button>
        </div>
        <Sep />
        <ToolButton icon="undo" label="Undo" shortcut={`${MOD}Z`} disabled={disabled || !s?.canUndo} onClick={() => chain().undo().run()} />
        <ToolButton icon="redo" label="Redo" shortcut={`${MOD}Shift+Z`} disabled={disabled || !s?.canRedo} onClick={() => chain().redo().run()} />
        <Sep />
        <label className="gm-visually-hidden" htmlFor={`block-${doc.id}`}>
          Block type
        </label>
        <select
          id={`block-${doc.id}`}
          className="gm-select"
          disabled={disabled}
          value={s?.block ?? 'p'}
          data-testid="block-type"
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') chain().setParagraph().run();
            else if (v === 'code') chain().toggleCodeBlock().run();
            else chain().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6 }).run();
          }}
        >
          <option value="p">Paragraph</option>
          {[1, 2, 3, 4, 5, 6].map((l) => (
            <option key={l} value={`h${l}`}>
              Heading {l}
            </option>
          ))}
          <option value="code">Code block</option>
        </select>
        <ToolButton icon="bold" label="Bold" shortcut={`${MOD}B`} pressed={!!s?.bold} disabled={disabled} onClick={() => chain().toggleBold().run()} testId="md-bold" />
        <ToolButton icon="italic" label="Italic" shortcut={`${MOD}I`} pressed={!!s?.italic} disabled={disabled} onClick={() => chain().toggleItalic().run()} />
        <ToolButton icon="underline" label="Underline" shortcut={`${MOD}U`} pressed={!!s?.underline} disabled={disabled} onClick={() => chain().toggleUnderline().run()} />
        <ToolButton icon="strike" label="Strikethrough" pressed={!!s?.strike} disabled={disabled} onClick={() => chain().toggleStrike().run()} />
        <ToolButton icon="code" label="Inline code" pressed={!!s?.code} disabled={disabled} onClick={() => chain().toggleCode().run()} />
        <ToolButton icon="link" label="Link" pressed={!!s?.link} disabled={disabled} onClick={() => void editLink()} />
        <Sep />
        <ColorPicker
          label="Text color"
          icon="textColor"
          presets={PRESET_TEXT_COLORS}
          current={s?.color}
          disabled={disabled}
          clearLabel="Reset text color"
          testId="md-text-color"
          onPick={(c) => chain().setColor(c).run()}
          onClear={() => chain().unsetColor().run()}
        />
        <ColorPicker
          label="Highlight color"
          icon="highlight"
          presets={PRESET_FILL_COLORS}
          current={s?.bg}
          disabled={disabled}
          clearLabel="Remove highlight"
          testId="md-highlight"
          onPick={(c) => chain().setBackgroundColor(c).run()}
          onClear={() => chain().unsetBackgroundColor().run()}
        />
        <ToolButton icon="clear" label="Clear formatting" disabled={disabled} onClick={() => chain().unsetAllMarks().run()} />
        <Sep />
        <ToolButton icon="ul" label="Bulleted list" pressed={!!s?.bullet} disabled={disabled} onClick={() => chain().toggleBulletList().run()} />
        <ToolButton icon="ol" label="Numbered list" pressed={!!s?.ordered} disabled={disabled} onClick={() => chain().toggleOrderedList().run()} />
        <ToolButton icon="task" label="Task list" pressed={!!s?.task} disabled={disabled} onClick={() => chain().toggleTaskList().run()} />
        <ToolButton icon="quote" label="Blockquote" pressed={!!s?.quote} disabled={disabled} onClick={() => chain().toggleBlockquote().run()} />
        <ToolButton icon="codeblock" label="Code block" pressed={s?.block === 'code'} disabled={disabled} onClick={() => chain().toggleCodeBlock().run()} />
        <ToolButton icon="hr" label="Horizontal rule" disabled={disabled} onClick={() => chain().setHorizontalRule().run()} />
        <ToolButton icon="table" label="Insert table" disabled={disabled || !!s?.inTable} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} testId="md-table" />
        {s?.inTable && !disabled && (
          <span className="gm-table-tools" role="group" aria-label="Table">
            <ToolButton icon="rowBelow" label="Add row below" onClick={() => chain().addRowAfter().run()} />
            <ToolButton icon="colRight" label="Add column right" onClick={() => chain().addColumnAfter().run()} />
            <ToolButton icon="delRow" label="Delete row" onClick={() => chain().deleteRow().run()} />
            <ToolButton icon="delCol" label="Delete column" onClick={() => chain().deleteColumn().run()} />
            <ToolButton icon="close" label="Delete table" onClick={() => chain().deleteTable().run()} />
          </span>
        )}
      </div>
      <div className="gm-md-scroll">
        <div className="gm-paper" hidden={doc.mode !== 'visual'}>
          <EditorContent editor={editor} />
        </div>
        {doc.mode === 'raw' && (
          <div className="gm-raw-wrap">
            <label className="gm-visually-hidden" htmlFor={`raw-${doc.id}`}>
              Raw Markdown
            </label>
            <textarea
              id={`raw-${doc.id}`}
              className="gm-raw"
              value={doc.markdown}
              spellCheck={false}
              data-testid="md-raw"
              onChange={(e) => setMarkdown(doc.id, e.target.value)}
            />
            <p className="gm-help">
              Colors and highlights are stored as <code>&lt;span style=&quot;color: #rrggbb; background-color: #rrggbb&quot;&gt;</code>. Other HTML is not rendered.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
