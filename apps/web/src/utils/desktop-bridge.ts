interface TauriInternals {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

function getTauriInternals(): TauriInternals | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return win.__TAURI_INTERNALS__?.invoke ? win.__TAURI_INTERNALS__ : null;
}

export function isTauriRuntime(): boolean {
  return getTauriInternals() !== null;
}

export async function sendDesktopNotification(
  title: string,
  body: string,
): Promise<void> {
  const internals = getTauriInternals();
  if (internals) {
    try {
      await internals.invoke('send_desktop_notification', { title, body });
    } catch {
      // 通知权限未授或桌面环境受限时静默忽略
    }
    return;
  }

  if (
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    new Notification(title, { body });
  }
}

export function subscribeDesktopQuickCommand(handler: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const listener = () => handler();
  window.addEventListener('brickdesk:open-quick-command', listener);
  return () => window.removeEventListener('brickdesk:open-quick-command', listener);
}

export function subscribeDesktopMenuActions(handlers: {
  onQuickCommand?: () => void;
  onSearch?: () => void;
  onAI?: () => void;
  onSettings?: () => void;
}): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const cleanups: Array<() => void> = [];
  const bind = (eventName: string, fn?: () => void) => {
    if (!fn) return;
    const listener = () => fn();
    window.addEventListener(eventName, listener);
    cleanups.push(() => window.removeEventListener(eventName, listener));
  };
  bind('brickdesk:open-quick-command', handlers.onQuickCommand);
  bind('brickdesk:open-search', handlers.onSearch);
  bind('brickdesk:open-ai', handlers.onAI);
  bind('brickdesk:open-settings', handlers.onSettings);
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
