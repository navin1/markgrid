// Per-document hooks registered by mounted editors (e.g. flush pending Markdown
// serialization before saving).
export const mdFlush = new Map<string, () => void>();
