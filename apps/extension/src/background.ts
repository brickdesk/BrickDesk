const PENDING_CLIPS_KEY = 'brickdesk_pending_clips';
const MENU_ROOT_ID = 'brickdesk-root';
const MENU_CLIP_ID = 'brickdesk-clip-selection';
const MENU_OPEN_PANEL_ID = 'brickdesk-open-panel';

interface PendingClipPayload {
  url: string;
  title: string;
  siteName: string;
  excerpt?: string;
  selectionText?: string;
  clippedAt: string;
}

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ROOT_ID,
      title: 'BrickDesk 拼格',
      contexts: ['page', 'selection', 'link'],
    });
    chrome.contextMenus.create({
      id: MENU_CLIP_ID,
      parentId: MENU_ROOT_ID,
      title: '剪藏当前网页 / 选中文字至灵感块',
      contexts: ['page', 'selection', 'link'],
    });
    chrome.contextMenus.create({
      id: MENU_OPEN_PANEL_ID,
      parentId: MENU_ROOT_ID,
      title: '打开拼格侧边栏工作台',
      contexts: ['page', 'selection', 'link'],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  registerContextMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_OPEN_PANEL_ID) {
    if (typeof tab?.windowId === 'number') {
      void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
    return;
  }

  if (info.menuItemId !== MENU_CLIP_ID) {
    return;
  }

  const targetUrl = info.linkUrl ?? info.pageUrl ?? tab?.url ?? '';
  if (!targetUrl) {
    return;
  }

  let siteName = '';
  try {
    siteName = new URL(targetUrl).hostname;
  } catch {
    siteName = '';
  }

  const clip: PendingClipPayload = {
    url: targetUrl,
    title: tab?.title?.trim() || targetUrl,
    siteName,
    selectionText: info.selectionText?.trim() || undefined,
    excerpt: info.selectionText?.trim() || undefined,
    clippedAt: new Date().toISOString(),
  };

  void (async () => {
    const existing = await chrome.storage.local.get(PENDING_CLIPS_KEY);
    const list = Array.isArray(existing[PENDING_CLIPS_KEY])
      ? (existing[PENDING_CLIPS_KEY] as PendingClipPayload[])
      : [];
    await chrome.storage.local.set({
      [PENDING_CLIPS_KEY]: [...list, clip],
    });
    if (typeof tab?.windowId === 'number') {
      await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
  })();
});
