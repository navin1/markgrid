// Service worker: context-menu entry points. No network access, no host permissions; it only
// opens the workspace with an explicit, user-initiated action.

import { launchWorkspace, makeAction } from '../shared/launch';

const EXTS = ['md', 'markdown', 'csv', 'xls', 'xlsx', 'MD', 'CSV', 'XLS', 'XLSX'];
const LINK_PATTERNS = EXTS.flatMap((e) => [`*://*/*.${e}`, `*://*/*.${e}?*`, `*://*/*.${e}#*`, `file:///*.${e}`]);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'gridmark-open-link',
      title: 'Open link in GridMark',
      contexts: ['link'],
      targetUrlPatterns: LINK_PATTERNS,
    });
    chrome.contextMenus.create({
      id: 'gridmark-open-page',
      title: 'Open this file in GridMark',
      contexts: ['page'],
      documentUrlPatterns: LINK_PATTERNS,
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const url = info.menuItemId === 'gridmark-open-link' ? info.linkUrl : (info.pageUrl ?? tab?.url);
  if (!url) return;
  void launchWorkspace(makeAction('open-url', url));
});
