export interface CapturedWebClip {
  url: string;
  title: string;
  siteName: string;
  excerpt?: string;
  selectionText?: string;
  clippedAt: string;
}

const PENDING_CLIPS_KEY = 'brickdesk_pending_clips';

/**
 * 抓取当前激活标签页的 URL、标题、站点域名及选中文本/页面摘要
 */
export async function captureActiveTab(): Promise<CapturedWebClip> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    throw new Error('未检测到当前浏览页面');
  }

  const url = tab.url;
  let siteName = '';
  try {
    siteName = new URL(url).hostname;
  } catch {
    siteName = '';
  }

  const baseClip: CapturedWebClip = {
    url,
    title: tab.title?.trim() || url,
    siteName,
    clippedAt: new Date().toISOString(),
  };

  // 浏览器内置页面不允许注入脚本，降级为仅返回标题与地址
  if (/^(chrome|edge|about|chrome-extension):/i.test(url)) {
    return baseClip;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection()?.toString().trim() ?? '';
        const metaDesc =
          document
            .querySelector('meta[name="description"]')
            ?.getAttribute('content')
            ?.trim() ?? '';
        return {
          title: document.title?.trim() ?? '',
          selection,
          metaDesc,
        };
      },
    });
    const extracted = results[0]?.result;
    if (extracted) {
      return {
        ...baseClip,
        title: extracted.title || baseClip.title,
        selectionText: extracted.selection || undefined,
        excerpt: (extracted.selection || extracted.metaDesc || '').slice(0, 280) || undefined,
      };
    }
  } catch {
    // 某些站点限制脚本注入，保留基础信息
  }

  return baseClip;
}

/**
 * 读取并清空右键菜单缓存的待处理剪藏队列
 */
export async function consumePendingClips(): Promise<CapturedWebClip[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return [];
  }
  const res = await chrome.storage.local.get(PENDING_CLIPS_KEY);
  const raw = res[PENDING_CLIPS_KEY];
  if (!Array.isArray(raw) || raw.length === 0) {
    return [];
  }
  await chrome.storage.local.remove(PENDING_CLIPS_KEY);
  return raw as CapturedWebClip[];
}
