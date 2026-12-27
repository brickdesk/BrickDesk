import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Loader2,
  RefreshCw,
  Target,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  MAX_FOCUS_TASKS,
  SelfHostedSyncAdapter,
  WebDAVSyncAdapter,
  addFocusTask,
  ensureDailyPage,
  formatCurrency,
  generateId,
  getLocalDateString,
  getWorkspaceSettings,
  insertBlock,
  parseQuickFinanceCommand,
  reorderBlocks,
  saveWorkspaceSettings,
  softDeleteBlock,
  updateBlockData,
  updateBlockMeta,
  type BlockDataMap,
  type BlockType,
  type BrickBlock,
  type WorkspaceSettings,
} from '@brickdesk/core';
import {
  BlockEngine,
  BrickDeskLogo,
  THEME_CACHE_KEY,
  ThemeProvider,
  ThemeToggleButton,
  cn,
} from '@brickdesk/ui';
import {
  captureActiveTab,
  consumePendingClips,
  type CapturedWebClip,
} from './utils/clipper';

type FilterTab = 'all' | 'focus' | 'clip' | 'biz';

function SidePanelInner() {
  const today = useMemo(() => getLocalDateString(), []);
  const [blocks, setBlocks] = useState<BrickBlock[]>([]);
  const [settings, setSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS,
  );
  const [tab, setTab] = useState<FilterTab>('all');
  const [quickInput, setQuickInput] = useState('');
  const [clipping, setClipping] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    tone: 'ok' | 'err';
  } | null>(null);

  const flash = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setNotice({ text, tone });
    setTimeout(() => setNotice(null), 2600);
  }, []);

  const refresh = useCallback(async () => {
    const [pageData, loadedSettings] = await Promise.all([
      ensureDailyPage(today),
      getWorkspaceSettings(),
    ]);
    setBlocks(pageData.blocks);
    setSettings(loadedSettings);
  }, [today]);

  const saveClipAsBlock = useCallback(
    async (clip: CapturedWebClip) => {
      const mdLines: string[] = [];
      if (clip.selectionText) {
        mdLines.push(`> ${clip.selectionText}`);
      } else if (clip.excerpt) {
        mdLines.push(clip.excerpt);
      }
      await insertBlock(today, 'clip-note-block', {
        title: `网页剪藏 · ${clip.siteName || '链接'}`,
        data: {
          markdown: mdLines.join('\n\n'),
          tags: ['剪藏'],
          source: 'extension',
          linkPreview: {
            url: clip.url,
            title: clip.title,
            siteName: clip.siteName,
            excerpt: clip.excerpt,
            clippedAt: clip.clippedAt,
          },
        },
      });
    },
    [today],
  );

  // 初始化并消费右键菜单队列中的剪藏内容
  useEffect(() => {
    void (async () => {
      await refresh();
      const pending = await consumePendingClips();
      if (pending.length > 0) {
        for (const clip of pending) {
          await saveClipAsBlock(clip);
        }
        await refresh();
        setTab('clip');
        flash(`已导入 ${pending.length} 条右键剪藏`);
      }
    })();
  }, [flash, refresh, saveClipAsBlock]);

  const handleClipActivePage = async () => {
    setClipping(true);
    try {
      const clip = await captureActiveTab();
      await saveClipAsBlock(clip);
      await refresh();
      setTab('clip');
      flash('已剪藏当前网页至灵感块');
    } catch (err) {
      flash(err instanceof Error ? err.message : '剪藏失败', 'err');
    } finally {
      setClipping(false);
    }
  };

  const handleQuickFinanceOrNote = async () => {
    const raw = quickInput.trim();
    if (!raw) return;

    const parsed = parseQuickFinanceCommand(raw, settings.defaultCurrency);
    if (parsed) {
      let metricsBlock = blocks.find(
        (b): b is Extract<BrickBlock, { type: 'metrics-brief-block' }> =>
          b.type === 'metrics-brief-block',
      );
      if (!metricsBlock) {
        metricsBlock = await insertBlock(today, 'metrics-brief-block');
      }
      await updateBlockData<'metrics-brief-block'>(metricsBlock.id, (cur) => ({
        ...cur,
        transactions: [
          {
            id: generateId(),
            kind: parsed.kind,
            channel: parsed.channel,
            label: parsed.label,
            amount: parsed.amount,
            currency: parsed.currency,
            occurredAt: new Date().toISOString(),
            source: 'quick_command',
          },
          ...cur.transactions,
        ],
      }));
      setQuickInput('');
      await refresh();
      flash(
        `已记账 ${formatCurrency(parsed.kind === 'expense' ? -parsed.amount : parsed.amount, parsed.currency, { showSign: true })}`,
      );
      return;
    }

    // 非记账格式写入今日灵感剪藏块
    await insertBlock(today, 'clip-note-block', {
      title: '随手记灵感',
      data: {
        markdown: raw,
        tags: ['速记'],
        source: 'extension',
      },
    });
    setQuickInput('');
    await refresh();
    setTab('clip');
    flash('已写入今日灵感块');
  };

  const handleAddFocusTask = async () => {
    const raw = quickInput.trim();
    if (!raw) return;
    let focusBlock = blocks.find(
      (b): b is Extract<BrickBlock, { type: 'focus-block' }> =>
        b.type === 'focus-block',
    );
    if (!focusBlock) {
      focusBlock = await insertBlock(today, 'focus-block');
    }
    try {
      await updateBlockData<'focus-block'>(focusBlock.id, (cur) =>
        addFocusTask(cur, raw, 25),
      );
      setQuickInput('');
      await refresh();
      setTab('focus');
      flash('已添加至今日聚焦');
    } catch (err) {
      flash(err instanceof Error ? err.message : '添加失败', 'err');
    }
  };

  const handleSync = async () => {
    if (settings.activeSyncProvider === 'self-hosted') {
      if (!settings.selfHosted.endpoint.trim() || !settings.selfHosted.syncKey.trim()) {
        flash('请先在主工作台配置自有同步服务', 'err');
        return;
      }
      setSyncing(true);
      try {
        const adapter = new SelfHostedSyncAdapter({ config: settings.selfHosted });
        const res = await adapter.sync();
        await refresh();
        flash(res.message, res.ok ? 'ok' : 'err');
      } finally {
        setSyncing(false);
      }
      return;
    }

    if (!settings.webdav.username.trim() || !settings.webdav.password) {
      flash('请先在主工作台配置云盘同步', 'err');
      return;
    }
    setSyncing(true);
    try {
      const adapter = new WebDAVSyncAdapter({ config: settings.webdav });
      const res = await adapter.sync();
      await refresh();
      flash(res.message, res.ok ? 'ok' : 'err');
    } finally {
      setSyncing(false);
    }
  };

  const focusCount = useMemo(() => {
    const focusBlock = blocks.find(
      (b): b is Extract<BrickBlock, { type: 'focus-block' }> =>
        b.type === 'focus-block',
    );
    return focusBlock?.data.tasks.length ?? 0;
  }, [blocks]);

  const visibleBlocks = useMemo(() => {
    if (tab === 'all') return blocks;
    if (tab === 'focus') return blocks.filter((b) => b.type === 'focus-block');
    if (tab === 'clip') return blocks.filter((b) => b.type === 'clip-note-block');
    return blocks.filter(
      (b) =>
        b.type === 'metrics-brief-block' ||
        b.type === 'project-pipeline-block' ||
        b.type === 'asset-renewal-block',
    );
  }, [blocks, tab]);

  const handleUpdateBlockData = useCallback(
    async <T extends BlockType>(blockId: string, nextData: BlockDataMap[T]) => {
      const updatedAt = new Date().toISOString();
      setBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId
            ? ({ ...block, data: nextData, updatedAt } as BrickBlock)
            : block,
        ),
      );
      await updateBlockData<T>(blockId, () => nextData);
    },
    [],
  );

  const handleUpdateBlockMeta = useCallback(
    async (
      blockId: string,
      patch: Partial<Pick<BrickBlock, 'title' | 'collapsed'>>,
    ) => {
      const updatedAt = new Date().toISOString();
      setBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId ? { ...block, ...patch, updatedAt } : block,
        ),
      );
      await updateBlockMeta(blockId, patch);
    },
    [],
  );

  return (
    <div className="flex h-screen flex-col bg-[var(--solo-bg)] text-[var(--solo-text)]">
      {/* 顶部紧凑栏 */}
      <header className="flex items-center justify-between border-b border-[var(--solo-border)] bg-[var(--solo-surface)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <BrickDeskLogo className="h-6 w-6" />
          <div>
            <div className="text-xs font-semibold leading-tight text-[var(--solo-text)]">
              BrickDesk 拼格
            </div>
            <div className="font-mono text-[10px] text-[var(--solo-text-subtle)]">
              {today}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            title="云端同步"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] text-[var(--solo-text-muted)] hover:text-[var(--solo-text)] disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', syncing && 'animate-spin')} />
          </button>
          <ThemeToggleButton className="h-7 px-2" />
        </div>
      </header>

      {/* 一键剪藏与极速录入区 */}
      <div className="space-y-2 border-b border-[var(--solo-border)] bg-[var(--solo-surface)]/70 p-3">
        <button
          type="button"
          disabled={clipping}
          onClick={() => void handleClipActivePage()}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-3 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {clipping ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <BookmarkPlus className="h-3.5 w-3.5" />
          )}
          一键剪藏当前网页 / 选中文本
        </button>

        <div className="space-y-1.5">
          <input
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && quickInput.trim()) {
                if (e.metaKey || e.ctrlKey) {
                  void handleAddFocusTask();
                } else {
                  void handleQuickFinanceOrNote();
                }
              }
            }}
            placeholder="+500 尾款 · -35 域名 · Ctrl+Enter 加聚焦"
            className="solo-input text-xs"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!quickInput.trim()}
              onClick={() => void handleQuickFinanceOrNote()}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-45"
            >
              <Zap className="h-3 w-3 text-[var(--solo-accent)]" />
              记账 / 灵感
            </button>
            <button
              type="button"
              disabled={!quickInput.trim()}
              onClick={() => void handleAddFocusTask()}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-45"
            >
              <Target className="h-3 w-3 text-[var(--solo-accent)]" />
              加入聚焦
            </button>
          </div>
        </div>

        {notice ? (
          <div
            className={cn(
              'rounded-md px-2.5 py-1 text-[11px] font-medium',
              notice.tone === 'ok'
                ? 'bg-[var(--solo-success-soft)] text-[var(--solo-success)]'
                : 'bg-[var(--solo-danger-soft)] text-[var(--solo-danger)]',
            )}
          >
            {notice.text}
          </div>
        ) : null}
      </div>

      {/* 视图筛选标签 */}
      <div className="grid grid-cols-4 gap-1 border-b border-[var(--solo-border)] px-3 py-2 text-[11px]">
        {(
          [
            { id: 'all', label: '全部' },
            { id: 'focus', label: `聚焦 ${focusCount}/${MAX_FOCUS_TASKS}` },
            { id: 'clip', label: '剪藏' },
            { id: 'biz', label: '收支/项' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'rounded-md py-1 font-medium transition-colors',
              tab === item.id
                ? 'bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]'
                : 'text-[var(--solo-text-subtle)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 紧凑区块流 */}
      <main className="solo-scroll flex-1 overflow-y-auto p-3">
        <BlockEngine
          blocks={visibleBlocks}
          pageDate={today}
          compact
          exchangeRates={settings.exchangeRates}
          onUpdateBlockData={handleUpdateBlockData}
          onUpdateBlockMeta={handleUpdateBlockMeta}
          onReorderBlocks={async (ordered) => {
            await reorderBlocks(today, ordered);
            await refresh();
          }}
          onInsertBlock={async (type, afterId) => {
            await insertBlock(today, type, { afterBlockId: afterId });
            await refresh();
          }}
          onDeleteBlock={async (blockId) => {
            await softDeleteBlock(blockId);
            await refresh();
          }}
        />
      </main>
    </div>
  );
}

export function SidePanelApp() {
  const [themeMode, setThemeMode] = useState<WorkspaceSettings['theme']>(() => {
    try {
      const cached = localStorage.getItem(THEME_CACHE_KEY);
      if (cached === 'system' || cached === 'light' || cached === 'dark') {
        return cached;
      }
    } catch {
      // 隐私模式忽略
    }
    return 'system';
  });

  useEffect(() => {
    void getWorkspaceSettings().then((s) => setThemeMode(s.theme));
  }, []);

  return (
    <ThemeProvider
      value={themeMode}
      onChange={(next) => {
        setThemeMode(next);
        void saveWorkspaceSettings({ theme: next });
      }}
    >
      <SidePanelInner />
    </ThemeProvider>
  );
}
