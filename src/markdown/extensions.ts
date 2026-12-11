// TipTap schema used by both the visual editor and tests (no React here).

import type { AnyExtension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import Image from '@tiptap/extension-image';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';

const lowlight = createLowlight(common);

/** Images load only from http(s) or data:image URLs. Relative/local paths (which would resolve
 *  inside the extension) render as a labelled placeholder; the Markdown keeps the original src. */
export function isLoadableImageSrc(src: unknown): boolean {
  return typeof src === 'string' && /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|avif|bmp);)/i.test(src.trim());
}

const SafeImage = Image.extend({
  renderHTML({ HTMLAttributes }) {
    if (isLoadableImageSrc(HTMLAttributes.src)) return ['img', HTMLAttributes];
    const label = HTMLAttributes.alt || HTMLAttributes.src || 'image';
    return ['span', { class: 'gm-img-missing', title: `Image not loaded: ${HTMLAttributes.src ?? ''}`, 'data-src': HTMLAttributes.src ?? '' }, `🖼 ${label}`];
  },
});

export function editorExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: false,
        linkOnPaste: true,
        protocols: ['http', 'https', 'mailto', 'tel'],
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null },
      },
      // Undo/redo history and trailing node remain enabled.
    }),
    CodeBlockLowlight.configure({ lowlight, defaultLanguage: null, languageClassPrefix: 'language-' }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    TextStyle,
    Color,
    BackgroundColor,
    SafeImage.configure({ inline: true, allowBase64: true }),
  ];
}
