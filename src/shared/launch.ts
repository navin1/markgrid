// Passing actions from the popup / context menu to the workspace page.
//
// The popup closes as soon as focus moves, so it cannot wait for the workspace to load.
// - If a workspace tab exists, the action is written to chrome.storage.session; the open
//   workspace listens for that change, consumes it and removes it.
// - Otherwise a new workspace tab is opened with the action encoded in the URL
//   (?action=…&url=…), which the page reads once and strips from its address.

export type ActionType = 'open-workspace' | 'new-markdown' | 'new-sheet' | 'open-file' | 'open-url';

export interface PendingAction {
  type: ActionType;
  url?: string;
  nonce: string;
}

export const PENDING_KEY = 'gridmark.pendingAction';
export const WORKSPACE_PATH = 'workspace.html';

export const ACTION_TYPES: ActionType[] = ['open-workspace', 'new-markdown', 'new-sheet', 'open-file', 'open-url'];

export function makeAction(type: ActionType, url?: string): PendingAction {
  return { type, url, nonce: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}` };
}

export function actionToQuery(a: PendingAction): string {
  const p = new URLSearchParams({ action: a.type, nonce: a.nonce });
  if (a.url) p.set('url', a.url);
  return `?${p.toString()}`;
}

export function actionFromQuery(search: string): PendingAction | null {
  const p = new URLSearchParams(search);
  const type = p.get('action') as ActionType | null;
  if (!type || !ACTION_TYPES.includes(type)) return null;
  return { type, url: p.get('url') ?? undefined, nonce: p.get('nonce') ?? 'query' };
}

async function findWorkspaceTab(): Promise<{ tabId: number; windowId: number } | null> {
  const base = chrome.runtime.getURL(WORKSPACE_PATH);
  // runtime.getContexts (Chrome 116+) finds our own pages without the "tabs" permission.
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] });
    const ctx = contexts.find((c) => c.documentUrl?.startsWith(base) && c.tabId !== undefined && c.tabId >= 0);
    if (ctx) return { tabId: ctx.tabId, windowId: ctx.windowId };
  }
  return null;
}

/** Open or focus the workspace and hand it the action. */
export async function launchWorkspace(action: PendingAction): Promise<void> {
  const existing = await findWorkspaceTab();
  if (existing) {
    await chrome.storage.session.set({ [PENDING_KEY]: action });
    await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL(WORKSPACE_PATH) + actionToQuery(action) });
}

export const SUPPORTED_EXTENSIONS = ['md', 'markdown', 'csv', 'xls', 'xlsx'];
