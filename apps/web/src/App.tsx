import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  Menu,
  MessageSquarePlus,
  MonitorDown,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  SelfHostedSyncAdapter,
  SyncScheduler,
  WebDAVSyncAdapter,
  addDays,
  addFocusTask,
  clearAllWorkspaceData,
  db,
  ensureDailyPage,
  exportPageToMarkdown,
  exportWorkspaceSnapshot,
  formatCurrency,
  generateId,
  getLocalDateString,
  getMonthKey,
  getWorkspaceSettings,
  importWorkspaceSnapshot,
  insertBlock,
  listDailyPages,
  listMetricsBlocksByMonth,
  mergeSnapshots,
  renderBlockToMarkdown,
  reorderBlocks,
  restoreBlock,
  saveWorkspaceSettings,
  seedDemoWorkspace,
  softDeleteBlock,
  summarizeAssetRenewals,
  summarizeMonthlyMetrics,
  summarizeProjectPipeline,
  updateBlockData,
  updateBlockMeta,
  type BlockDataMap,
  type BlockType,
  type DailyPage,
  type MonthlyMetricsSummary,
  type ParsedQuickFinanceCommand,
  type PublicSiteConfig,
  type BrickBlock,
  type SyncSnapshot,
  type WorkspaceSettings,
} from '@brickdesk/core';
import {
  BlockEngine,
  BrickDeskLogo,
  ContextMenu,
  GlobalSearchModal,
  THEME_CACHE_KEY,
  ThemeProvider,
  ThemeToggleButton,
  cn,
  type AICopilotParsedTask,
  type AICopilotParsedTransaction,
  type ContextMenuItem,
} from '@brickdesk/ui';
import { QuickCommandModal } from './components/QuickCommandModal';
import {
  isTauriRuntime,
  sendDesktopNotification,
  subscribeDesktopMenuActions,
} from './utils/desktop-bridge';
import { downloadTextFile } from './utils/download';

const AICopilotPanel = lazy(() =>
  import('@brickdesk/ui').then((m) => ({ default: m.AICopilotPanel })),
);
const SettingsSyncModal = lazy(() =>
  import('./components/SettingsSyncModal').then((m) => ({
    default: m.SettingsSyncModal,
  })),
);
const FeedbackCommunityModal = lazy(() =>
  import('./components/FeedbackCommunityModal').then((m) => ({
    default: m.FeedbackCommunityModal,
  })),
);

const DEMO_SEEDED_KEY = 'brickdesk_demo_seeded';
const DEMO_DISMISSED_KEY = 'brickdesk_guide_dismissed';

interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
  action?: {
    label: string;
    onClick: () => void;
  };
}

function getInitialThemeMode(): WorkspaceSettings['theme'] {
  try {
    const cached = localStorage.getItem(THEME_CACHE_KEY);
    if (cached === 'system' || cached === 'light' || cached === 'dark') {
      return cached;
    }
  } catch {
    // 隐私模式忽略
  }
  return 'system';
}

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl ';

function getRelativeDayLabel(date: string, today: string): string | null {
  if (date === today) return '今天';
  if (date === addDays(today, -1)) return '昨天';
  if (date === addDays(today, 1)) return '明天';
  return null;
}

function WorkbenchInner() {
  const today = useMemo(() => getLocalDateString(), []);
  const [currentDate, setCurrentDate] = useState<string>(today);
  const [pages, setPages] = useState<DailyPage[]>([]);
  const [allBlocks, setAllBlocks] = useState<BrickBlock[]>([]);
  const [blocks, setBlocks] = useState<BrickBlock[]>([]);
  const [settings, setSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS,
  );
  const [monthlySummary, setMonthlySummary] = useState<
    MonthlyMetricsSummary | undefined
  >(undefined);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInitialText, setAiInitialText] = useState<string | undefined>(
    undefined,
  );
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(
    null,
  );
  const [siteConfig, setSiteConfig] = useState<Partial<PublicSiteConfig>>({});
  const [siteAnnouncement, setSiteAnnouncement] = useState<string>('');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pageCtx, setPageCtx] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 0,
    y: 0,
  });

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback(
    (
      message: string,
      tone: ToastState['tone'] = 'info',
      action?: ToastState['action'],
    ) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({ message, tone, action });
      toastTimerRef.current = setTimeout(
        () => setToast(null),
        action ? 5200 : 3200,
      );
    },
    [],
  );

  const refreshWorkspace = useCallback(
    async (targetDate: string) => {
      // 首次访问自动预填示例数据，降低新用户上手门槛
      const existingCount = await db.pages.count();
      if (existingCount === 0) {
        let alreadySeeded = false;
        try {
          alreadySeeded = localStorage.getItem(DEMO_SEEDED_KEY) === '1';
        } catch {
          // 忽略隐私模式
        }
        if (!alreadySeeded) {
          await seedDemoWorkspace(targetDate);
          try {
            localStorage.setItem(DEMO_SEEDED_KEY, '1');
            localStorage.removeItem(DEMO_DISMISSED_KEY);
          } catch {
            // 忽略
          }
          setIsDemoMode(true);
          setShowOnboarding(true);
        }
      }

      const [pageData, pageList, loadedSettings, metricsBlocks, everyBlock] =
        await Promise.all([
          ensureDailyPage(targetDate),
          listDailyPages(90),
          getWorkspaceSettings(),
          listMetricsBlocksByMonth(getMonthKey(targetDate)),
          db.blocks.toArray(),
        ]);

      setBlocks(pageData.blocks);
      setPages(pageList);
      setSettings(loadedSettings);
      setAllBlocks(everyBlock.filter((b) => !b.deletedAt));
      setMonthlySummary(
        summarizeMonthlyMetrics(
          metricsBlocks,
          getMonthKey(targetDate),
          loadedSettings.defaultCurrency,
          loadedSettings.exchangeRates,
        ),
      );
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    void refreshWorkspace(currentDate);
  }, [currentDate, refreshWorkspace]);

  // 全局键盘快捷键：Cmd/Ctrl + K（秒搜）与 Cmd/Ctrl + J（快捷指令）
  // 使用 capture 阶段并同时匹配 event.code，兼容浏览器默认抢占与中文输入法
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const isK = key === 'k' || event.code === 'KeyK';
      const isJ = key === 'j' || event.code === 'KeyJ';
      if (isK) {
        event.preventDefault();
        event.stopPropagation();
        setQuickOpen(false);
        setSearchOpen((prev) => !prev);
      } else if (isJ) {
        event.preventDefault();
        event.stopPropagation();
        setSearchOpen(false);
        setQuickOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKey, { capture: true });
    };
  }, []);

  // 监听桌面端系统托盘右键菜单快捷动作
  useEffect(() => {
    return subscribeDesktopMenuActions({
      onQuickCommand: () => setQuickOpen(true),
      onSearch: () => setSearchOpen(true),
      onAI: () => setAiOpen(true),
      onSettings: () => setSettingsOpen(true),
    });
  }, []);

  // AI 副驾弹窗支持 ESC 关闭
  useEffect(() => {
    if (!aiOpen) return;
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setAiOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [aiOpen]);

  // 自动定时同步调度（统一支持云端同步与坚果云/WebDAV）
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeSyncInterval =
    settings.activeSyncProvider === 'self-hosted'
      ? (settings.selfHosted.autoSyncIntervalMinutes ?? 5)
      : settings.webdav.autoSyncIntervalMinutes;
  const activeSyncEnabled =
    settings.activeSyncProvider === 'self-hosted'
      ? settings.selfHosted.enabled
      : settings.webdav.enabled;

  useEffect(() => {
    const scheduler = new SyncScheduler(
      () => {
        const s = settingsRef.current;
        if (s.activeSyncProvider === 'self-hosted') {
          if (
            !s.selfHosted.enabled ||
            !s.selfHosted.endpoint.trim() ||
            !s.selfHosted.syncKey.trim()
          ) {
            return null;
          }
          return new SelfHostedSyncAdapter({ config: s.selfHosted });
        }
        if (
          !s.webdav.enabled ||
          !s.webdav.username.trim() ||
          !s.webdav.password
        ) {
          return null;
        }
        return new WebDAVSyncAdapter({ config: s.webdav });
      },
      (result) => {
        if (result.ok) {
          void refreshWorkspace(currentDate);
        }
      },
    );
    if (activeSyncEnabled && activeSyncInterval > 0) {
      scheduler.start(activeSyncInterval);
    }
    return () => scheduler.stop();
  }, [activeSyncEnabled, activeSyncInterval, currentDate, refreshWorkspace]);

  // 非阻塞拉取线上公告与统计配置（离线时静默忽略）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('https://sync.brickdesk.cn/v1/public/config');
        if (!res.ok) return;
        const cfg = (await res.json()) as Partial<PublicSiteConfig>;
        if (cancelled) return;
        setSiteConfig(cfg);
        if (cfg.seoTitle && cfg.seoTitle.trim()) {
          document.title = cfg.seoTitle.trim();
        }
        if (cfg.seoDescription && cfg.seoDescription.trim()) {
          let metaDesc = document.querySelector('meta[name="description"]');
          if (!metaDesc) {
            metaDesc = document.createElement('meta');
            metaDesc.setAttribute('name', 'description');
            document.head.appendChild(metaDesc);
          }
          metaDesc.setAttribute('content', cfg.seoDescription.trim());
        }
        if (cfg.seoKeywords && cfg.seoKeywords.trim()) {
          let metaKw = document.querySelector('meta[name="keywords"]');
          if (!metaKw) {
            metaKw = document.createElement('meta');
            metaKw.setAttribute('name', 'keywords');
            document.head.appendChild(metaKw);
          }
          metaKw.setAttribute('content', cfg.seoKeywords.trim());
        }
        if (cfg.announcement && cfg.announcement.trim()) {
          setSiteAnnouncement(cfg.announcement.trim());
        }
        if (
          cfg.analyticsHeadHtml &&
          cfg.analyticsHeadHtml.trim() &&
          !document.querySelector('[data-brickdesk-analytics]')
        ) {
          const tpl = document.createElement('template');
          tpl.innerHTML = cfg.analyticsHeadHtml;
          for (const node of Array.from(tpl.content.childNodes)) {
            if (node instanceof HTMLScriptElement) {
              const s = document.createElement('script');
              s.dataset.brickdeskAnalytics = '1';
              for (const attr of Array.from(node.attributes)) {
                s.setAttribute(attr.name, attr.value);
              }
              if (node.textContent) s.textContent = node.textContent;
              document.head.appendChild(s);
            }
          }
        }
      } catch {
        // 纯离线环境静默忽略
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 头部业务摘要指标
  const pendingBalanceTotal = useMemo(() => {
    const projBlock = blocks.find(
      (b): b is Extract<BrickBlock, { type: 'project-pipeline-block' }> =>
        b.type === 'project-pipeline-block',
    );
    if (!projBlock) return 0;
    return summarizeProjectPipeline(projBlock.data.items, {
      baseCurrency: settings.defaultCurrency,
      exchangeRates: settings.exchangeRates,
      referenceDate: currentDate,
    }).totalPendingBalance;
  }, [blocks, currentDate, settings.defaultCurrency, settings.exchangeRates]);

  const urgentAssetCount = useMemo(() => {
    const assetBlock = blocks.find(
      (b): b is Extract<BrickBlock, { type: 'asset-renewal-block' }> =>
        b.type === 'asset-renewal-block',
    );
    if (!assetBlock) return 0;
    const summary = summarizeAssetRenewals(assetBlock.data.items, {
      referenceDate: currentDate,
      warningThresholdDays: assetBlock.data.warningThresholdDays,
      criticalThresholdDays: assetBlock.data.criticalThresholdDays,
      baseCurrency: settings.defaultCurrency,
      exchangeRates: settings.exchangeRates,
    });
    return summary.expiredCount + summary.criticalCount + summary.warningCount;
  }, [blocks, currentDate, settings.defaultCurrency, settings.exchangeRates]);

  // 桌面端每日一次原生系统提醒（待收尾款 / 续费预警）
  useEffect(() => {
    if (loading || !isTauriRuntime()) return;
    if (pendingBalanceTotal <= 0 && urgentAssetCount <= 0) return;

    const notifyKey = `brickdesk_notified_${today}`;
    if (sessionStorage.getItem(notifyKey)) return;

    const parts: string[] = [];
    if (pendingBalanceTotal > 0) {
      parts.push(
        `待收尾款 ${formatCurrency(pendingBalanceTotal, settings.defaultCurrency)}`,
      );
    }
    if (urgentAssetCount > 0) {
      parts.push(`${urgentAssetCount} 项资产即将到期`);
    }
    sessionStorage.setItem(notifyKey, '1');
    void sendDesktopNotification('BrickDesk 拼格 · 今日业务提醒', parts.join('，'));
  }, [
    loading,
    pendingBalanceTotal,
    settings.defaultCurrency,
    today,
    urgentAssetCount,
  ]);

  const handleSaveSettings = useCallback(
    async (patch: Partial<WorkspaceSettings>) => {
      const next = await saveWorkspaceSettings(patch);
      setSettings(next);
      return next;
    },
    [],
  );

  const handleUpdateBlockData = useCallback(
    async <T extends BlockType>(blockId: string, nextData: BlockDataMap[T]) => {
      let targetType: BlockType | null = null;
      const updatedAt = new Date().toISOString();

      // 乐观更新本地视图，确保长文本输入与勾选零卡顿
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== blockId) return block;
          targetType = block.type;
          return { ...block, data: nextData, updatedAt } as BrickBlock;
        }),
      );
      setAllBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId
            ? ({ ...block, data: nextData, updatedAt } as BrickBlock)
            : block,
        ),
      );

      try {
        await updateBlockData<T>(blockId, () => nextData);
        if (targetType === 'metrics-brief-block') {
          const metricsBlocks = await listMetricsBlocksByMonth(
            getMonthKey(currentDate),
          );
          setMonthlySummary(
            summarizeMonthlyMetrics(
              metricsBlocks,
              getMonthKey(currentDate),
              settingsRef.current.defaultCurrency,
              settingsRef.current.exchangeRates,
            ),
          );
        }
      } catch (err) {
        showToast(
          err instanceof Error ? `保存失败：${err.message}` : '保存失败',
          'error',
        );
        await refreshWorkspace(currentDate);
      }
    },
    [currentDate, refreshWorkspace, showToast],
  );

  const handleUpdateBlockMeta = useCallback(
    async (
      blockId: string,
      patch: Partial<Pick<BrickBlock, 'title' | 'collapsed' | 'span'>>,
    ) => {
      const updatedAt = new Date().toISOString();
      setBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId ? { ...block, ...patch, updatedAt } : block,
        ),
      );
      setAllBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId ? { ...block, ...patch, updatedAt } : block,
        ),
      );
      await updateBlockMeta(blockId, patch);
    },
    [],
  );

  const handleLoadDemoData = useCallback(async () => {
    await seedDemoWorkspace(currentDate);
    try {
      localStorage.setItem(DEMO_SEEDED_KEY, '1');
      localStorage.removeItem(DEMO_DISMISSED_KEY);
    } catch {
      // 忽略
    }
    setIsDemoMode(true);
    setShowOnboarding(true);
    await refreshWorkspace(currentDate);
    showToast('已载入示例演示数据', 'success');
  }, [currentDate, refreshWorkspace, showToast]);

  const handleClearDemoOrAll = useCallback(async () => {
    await clearAllWorkspaceData(currentDate);
    try {
      localStorage.setItem(DEMO_SEEDED_KEY, '1');
      localStorage.setItem(DEMO_DISMISSED_KEY, '1');
    } catch {
      // 忽略
    }
    setIsDemoMode(false);
    setShowOnboarding(false);
    await refreshWorkspace(currentDate);
    showToast('已清空示例数据，开始记录你的工作台', 'success');
  }, [currentDate, refreshWorkspace, showToast]);

  const handleReorderBlocks = useCallback(
    async (orderedIds: string[]) => {
      const reordered = await reorderBlocks(currentDate, orderedIds);
      setBlocks(reordered);
    },
    [currentDate],
  );

  const handleInsertBlock = useCallback(
    async (type: BlockType, afterBlockId?: string) => {
      const inserted = await insertBlock(currentDate, type, { afterBlockId });
      await refreshWorkspace(currentDate);
      setHighlightedBlockId(inserted.id);
      setTimeout(() => setHighlightedBlockId(null), 1500);
      showToast('已插入新区块', 'success');
    },
    [currentDate, refreshWorkspace, showToast],
  );

  const handleDeleteBlock = useCallback(
    async (blockId: string) => {
      await softDeleteBlock(blockId);
      await refreshWorkspace(currentDate);
      showToast('已删除区块', 'info', {
        label: '撤销',
        onClick: () => {
          void restoreBlock(blockId).then(async () => {
            await refreshWorkspace(currentDate);
            setHighlightedBlockId(blockId);
            setTimeout(() => setHighlightedBlockId(null), 1500);
            showToast('已恢复区块', 'success');
          });
        },
      });
    },
    [currentDate, refreshWorkspace, showToast],
  );

  const handleExportBlock = useCallback(
    (block: BrickBlock, format: 'markdown' | 'json') => {
      if (format === 'json') {
        downloadTextFile(
          `brickdesk-${block.pageDate}-${block.type}.json`,
          JSON.stringify(block, null, 2),
          'application/json;charset=utf-8',
        );
      } else {
        downloadTextFile(
          `brickdesk-${block.pageDate}-${block.type}.md`,
          renderBlockToMarkdown(block, block.pageDate),
          'text/markdown;charset=utf-8',
        );
      }
      showToast(`已导出 ${format.toUpperCase()}`, 'success');
    },
    [showToast],
  );

  const handleExportPageMarkdown = useCallback(async () => {
    const md = await exportPageToMarkdown(currentDate);
    downloadTextFile(
      `BrickDesk-${currentDate}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
    showToast('已导出当前日期 Markdown', 'success');
  }, [currentDate, showToast]);

  const handleExportFullJson = useCallback(async () => {
    const snapshot = await exportWorkspaceSnapshot();
    downloadTextFile(
      `BrickDesk-backup-${currentDate}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json;charset=utf-8',
    );
    showToast('已导出全库备份 JSON', 'success');
  }, [currentDate, showToast]);

  const handleImportSnapshot = useCallback(
    async (snapshot: SyncSnapshot, mode: 'merge' | 'replace') => {
      if (mode === 'merge') {
        const local = await exportWorkspaceSnapshot();
        const merged = mergeSnapshots(local, snapshot).merged;
        await importWorkspaceSnapshot(merged, 'replace');
      } else {
        await importWorkspaceSnapshot(snapshot, 'replace');
      }
      await refreshWorkspace(currentDate);
      showToast('备份已导入并刷新工作台', 'success');
    },
    [currentDate, refreshWorkspace, showToast],
  );

  const handleManualSync = useCallback(async () => {
    if (settings.activeSyncProvider === 'self-hosted') {
      if (!settings.selfHosted.endpoint.trim() || !settings.selfHosted.syncKey.trim()) {
        setSettingsOpen(true);
        return;
      }
      setSyncing(true);
      try {
        const adapter = new SelfHostedSyncAdapter({ config: settings.selfHosted });
        const res = await adapter.sync();
        showToast(res.message, res.ok ? 'success' : 'error');
        await refreshWorkspace(currentDate);
      } finally {
        setSyncing(false);
      }
      return;
    }

    if (!settings.webdav.username.trim() || !settings.webdav.password) {
      setSettingsOpen(true);
      return;
    }
    setSyncing(true);
    try {
      const adapter = new WebDAVSyncAdapter({ config: settings.webdav });
      const res = await adapter.sync();
      showToast(res.message, res.ok ? 'success' : 'error');
      await refreshWorkspace(currentDate);
    } finally {
      setSyncing(false);
    }
  }, [currentDate, refreshWorkspace, settings.activeSyncProvider, settings.selfHosted, settings.webdav, showToast]);

  // 快捷写入 helpers（供 Cmd/Ctrl+J 与 AI 副驾复用）
  const appendFinanceTransactions = useCallback(
    async (
      items: Array<{
        kind: 'income' | 'expense';
        channel: ParsedQuickFinanceCommand['channel'];
        label: string;
        amount: number;
        currency: ParsedQuickFinanceCommand['currency'];
        source: 'quick_command' | 'ai';
      }>,
    ) => {
      let metricsBlock = blocks.find(
        (b): b is Extract<BrickBlock, { type: 'metrics-brief-block' }> =>
          b.type === 'metrics-brief-block',
      );
      if (!metricsBlock) {
        metricsBlock = await insertBlock(currentDate, 'metrics-brief-block');
      }
      const targetId = metricsBlock.id;
      const nowIso = new Date().toISOString();
      await updateBlockData<'metrics-brief-block'>(targetId, (cur) => ({
        ...cur,
        transactions: [
          ...items.map((item) => ({
            id: generateId(),
            kind: item.kind,
            channel: item.channel,
            label: item.label,
            amount: item.amount,
            currency: item.currency,
            occurredAt: nowIso,
            source: item.source,
          })),
          ...cur.transactions,
        ],
      }));
      await refreshWorkspace(currentDate);
      setHighlightedBlockId(targetId);
      setTimeout(() => setHighlightedBlockId(null), 1500);
    },
    [blocks, currentDate, refreshWorkspace],
  );

  const appendFocusTasks = useCallback(
    async (tasks: AICopilotParsedTask[]) => {
      let focusBlock = blocks.find(
        (b): b is Extract<BrickBlock, { type: 'focus-block' }> =>
          b.type === 'focus-block',
      );
      if (!focusBlock) {
        focusBlock = await insertBlock(currentDate, 'focus-block');
      }
      let added = 0;
      await updateBlockData<'focus-block'>(focusBlock.id, (cur) => {
        let next = cur;
        for (const task of tasks) {
          try {
            next = addFocusTask(next, task.title, task.estimatedMinutes);
            added += 1;
          } catch {
            break;
          }
        }
        return next;
      });
      await refreshWorkspace(currentDate);
      if (added === 0) {
        showToast('今日聚焦已达 3 个任务上限', 'error');
      } else {
        showToast(`已添加 ${added} 个聚焦任务`, 'success');
      }
    },
    [blocks, currentDate, refreshWorkspace, showToast],
  );

  const appendNoteMarkdown = useCallback(
    async (markdown: string) => {
      const clipBlock = blocks.find(
        (b): b is Extract<BrickBlock, { type: 'clip-note-block' }> =>
          b.type === 'clip-note-block',
      );
      if (clipBlock) {
        await updateBlockData<'clip-note-block'>(clipBlock.id, (cur) => ({
          ...cur,
          markdown: cur.markdown.trim()
            ? `${cur.markdown.trim()}\n\n${markdown}`
            : markdown,
        }));
      } else {
        await insertBlock(currentDate, 'clip-note-block', {
          data: {
            markdown,
            tags: [],
            source: 'web',
          },
        });
      }
      await refreshWorkspace(currentDate);
      showToast('已写入灵感剪藏块', 'success');
    },
    [blocks, currentDate, refreshWorkspace, showToast],
  );

  const handleNavigate = useCallback(
    (date: string, blockId?: string) => {
      setCurrentDate(date);
      setSidebarOpen(false);
      if (blockId) {
        setHighlightedBlockId(blockId);
        setTimeout(() => {
          const el = document.getElementById(`brick-block-${blockId}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
        setTimeout(() => setHighlightedBlockId(null), 2000);
      }
    },
    [],
  );

  const handleTriggerWebhook = useCallback(
    async (blockId: string, endpointUrl: string) => {
      try {
        const res = await fetch(endpointUrl);
        if (!res.ok) {
          throw new Error(`返回状态码 ${res.status}`);
        }
        const json = (await res.json()) as { uv?: number; pv?: number };
        await updateBlockData<'metrics-brief-block'>(blockId, (cur) => ({
          ...cur,
          traffic: {
            ...cur.traffic,
            uv: typeof json.uv === 'number' ? json.uv : cur.traffic.uv,
            pv: typeof json.pv === 'number' ? json.pv : cur.traffic.pv,
            sourceLabel: '外部接口同步',
            updatedAt: new Date().toISOString(),
          },
          webhook: cur.webhook
            ? { ...cur.webhook, lastSyncedAt: new Date().toISOString() }
            : undefined,
        }));
        await refreshWorkspace(currentDate);
        showToast('已拉取最新流量数据', 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? `拉取失败：${err.message}` : '拉取失败',
          'error',
        );
      }
    },
    [currentDate, refreshWorkspace, showToast],
  );

  const scrollToBlockType = useCallback(
    (type: BlockType) => {
      const target = blocks.find((b) => b.type === type);
      if (!target) return;
      setHighlightedBlockId(target.id);
      const el = document.getElementById(`brick-block-${target.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => setHighlightedBlockId(null), 1800);
    },
    [blocks],
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--solo-surface)]">
      {/* 品牌头 */}
      <div className="flex items-center justify-between border-b border-[var(--solo-border)] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <BrickDeskLogo className="h-7 w-7" />
          <div>
            <div className="text-sm font-semibold tracking-tight text-[var(--solo-text)]">
              BrickDesk
            </div>
            <div className="text-[10px] text-[var(--solo-text-subtle)]">
              拼格 · 本地优先
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-[var(--solo-text-subtle)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 快捷入口 */}
      <div className="space-y-1 p-3">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] px-2.5 py-1.5 text-xs text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            全局搜索
          </span>
          <kbd className="solo-kbd">{MOD_LABEL}K</kbd>
        </button>
        <button
          type="button"
          onClick={() => setQuickOpen(true)}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] px-2.5 py-1.5 text-xs text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
        >
          <span className="inline-flex items-center gap-2">
            <Zap className="h-3.5 w-3.5 text-[var(--solo-accent)]" />
            快捷指令
          </span>
          <kbd className="solo-kbd">{MOD_LABEL}J</kbd>
        </button>
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          className="flex w-full items-center gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] px-2.5 py-1.5 text-xs text-[var(--solo-text-muted)] hover:border-[var(--solo-accent)] hover:text-[var(--solo-text)]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[var(--solo-accent)]" />
          AI 副驾拆解
        </button>
      </div>

      {/* 日期时间轴 */}
      <div className="flex flex-1 flex-col overflow-hidden px-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold text-[var(--solo-text-subtle)]">
            日期时间轴
          </span>
          <button
            type="button"
            onClick={() => handleNavigate(today)}
            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--solo-accent)] hover:bg-[var(--solo-accent-soft)]"
          >
            回到今天
          </button>
        </div>

        <input
          type="date"
          value={currentDate}
          onChange={(e) => {
            if (e.target.value) handleNavigate(e.target.value);
          }}
          className="solo-input mb-2 font-mono text-xs"
        />

        <div className="solo-scroll flex-1 space-y-0.5 overflow-y-auto pb-3">
          {pages.map((page) => {
            const active = page.date === currentDate;
            const rel = getRelativeDayLabel(page.date, today);
            return (
              <button
                key={page.date}
                type="button"
                onClick={() => handleNavigate(page.date)}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                  active
                    ? 'bg-[var(--solo-accent-soft)] font-medium text-[var(--solo-text)]'
                    : 'text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]',
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="font-mono">{page.date}</span>
                  {rel ? (
                    <span className="rounded bg-[var(--solo-surface-elevated)] px-1 py-0.5 text-[10px] text-[var(--solo-accent)]">
                      {rel}
                    </span>
                  ) : null}
                </span>
                <span className="font-mono text-[10px] text-[var(--solo-text-subtle)]">
                  {page.blockIds.length}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 底部操作区：桌面端下载（仅浏览器显示） + 同步与设置 + 反馈小图标 + 主题切换 */}
      <div className="space-y-1.5 border-t border-[var(--solo-border)] p-3">
        {!isTauriRuntime() ? (
          <a
            href="https://www.brickdesk.cn/downloads/BrickDesk.exe?v=0.1.0"
            download="BrickDesk.exe"
            title="下载 Windows 轻量桌面端（约 6.8 MB · 支持 Alt+Space 全局呼出）"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--solo-accent)]/30 bg-[var(--solo-accent-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--solo-accent)] transition-opacity hover:opacity-90"
          >
            <MonitorDown className="h-3.5 w-3.5 shrink-0" />
            下载 Windows 桌面端
          </a>
        ) : null}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 text-xs font-medium text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
          >
            <Cloud className="h-3.5 w-3.5 shrink-0" />
            同步与设置
          </button>
          <button
            type="button"
            onClick={() => setFeedbackOpen(true)}
            title="反馈与交流群"
            aria-label="反馈与交流群"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] text-[var(--solo-text-muted)] transition-colors hover:border-[var(--solo-accent)] hover:text-[var(--solo-accent)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
          </button>
          <ThemeToggleButton className="h-8 shrink-0" />
        </div>
      </div>
    </div>
  );

  const handleWorkspaceContextMenu = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    const sel = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
    if (sel && sel.trim().length > 0) return;
    e.preventDefault();
    setPageCtx({ open: true, x: e.clientX, y: e.clientY });
  }, []);

  const pageMenuItems = useMemo<ContextMenuItem[]>(
    () => [
      {
        id: 'quick',
        label: '快捷记账与指令',
        icon: <Zap className="h-3.5 w-3.5 text-[var(--solo-accent)]" />,
        shortcut: `${MOD_LABEL}J`,
        onSelect: () => setQuickOpen(true),
      },
      {
        id: 'search',
        label: '全局搜索',
        icon: <Search className="h-3.5 w-3.5" />,
        shortcut: `${MOD_LABEL}K`,
        onSelect: () => setSearchOpen(true),
      },
      {
        id: 'ai',
        label: 'AI 副驾拆解',
        icon: <Sparkles className="h-3.5 w-3.5 text-[var(--solo-accent)]" />,
        onSelect: () => setAiOpen(true),
      },
      { type: 'separator', id: 'sep-1' },
      {
        id: 'sync',
        label: '立即云端同步',
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => void handleManualSync(),
      },
      {
        id: 'export',
        label: '导出当日 Markdown',
        icon: <Download className="h-3.5 w-3.5" />,
        onSelect: () => void handleExportPageMarkdown(),
      },
      { type: 'separator', id: 'sep-2' },
      {
        id: 'today',
        label: '回到今天',
        icon: <Calendar className="h-3.5 w-3.5" />,
        onSelect: () => handleNavigate(today),
      },
    ],
    [handleExportPageMarkdown, handleManualSync, handleNavigate, today],
  );

  return (
    <div
      className="flex h-screen overflow-hidden bg-[var(--solo-bg)] text-[var(--solo-text)]"
      onContextMenu={handleWorkspaceContextMenu}
    >
      {/* 桌面端固定左侧栏 */}
      <aside className="hidden w-64 shrink-0 border-r border-[var(--solo-border)] lg:block">
        {sidebarContent}
      </aside>

      {/* 移动端抽屉 */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-40 flex bg-black/50 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSidebarOpen(false);
          }}
        >
          <aside className="h-full w-64 max-w-[82vw] border-r border-[var(--solo-border)]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* 右侧主工作区 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 顶部一屏摘要栏 */}
        <header className="flex items-center justify-between gap-2 border-b border-[var(--solo-border)] bg-[var(--solo-surface)]/85 px-3 py-2 backdrop-blur sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="打开侧边栏"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--solo-border)] text-[var(--solo-text-muted)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="inline-flex shrink-0 items-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)]">
              <button
                type="button"
                onClick={() => handleNavigate(addDays(currentDate, -1))}
                title="前一天"
                className="rounded-l-lg p-1.5 text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-mono text-xs font-semibold text-[var(--solo-text)] sm:px-2.5">
                {currentDate}
              </span>
              <button
                type="button"
                onClick={() => handleNavigate(addDays(currentDate, 1))}
                title="后一天"
                className="rounded-r-lg p-1.5 text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {monthlySummary ? (
              <button
                type="button"
                onClick={() => scrollToBlockType('metrics-brief-block')}
                title="定位到流量与收入简报"
                className="hidden rounded-md bg-[var(--solo-bg)] px-2 py-1 font-mono text-[11px] text-[var(--solo-text-muted)] transition-colors hover:bg-[var(--solo-surface-hover)] xl:inline-flex"
              >
                本月净收入{' '}
                <strong
                  className={cn(
                    'ml-1',
                    monthlySummary.netIncome >= 0
                      ? 'text-[var(--solo-success)]'
                      : 'text-[var(--solo-danger)]',
                  )}
                >
                  {formatCurrency(
                    monthlySummary.netIncome,
                    monthlySummary.baseCurrency,
                    { showSign: true },
                  )}
                </strong>
              </button>
            ) : null}

            {pendingBalanceTotal > 0 ? (
              <button
                type="button"
                onClick={() => scrollToBlockType('project-pipeline-block')}
                title="定位到接单进度与待收尾款"
                className="hidden rounded-md bg-[var(--solo-warning-soft)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--solo-warning)] transition-opacity hover:opacity-85 md:inline-flex"
              >
                待收尾款 {formatCurrency(pendingBalanceTotal, settings.defaultCurrency)}
              </button>
            ) : null}

            {urgentAssetCount > 0 ? (
              <button
                type="button"
                onClick={() => scrollToBlockType('asset-renewal-block')}
                title="定位到资产续费预警"
                className="hidden items-center gap-1 rounded-md bg-[var(--solo-danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--solo-danger)] transition-opacity hover:opacity-85 md:inline-flex"
              >
                <AlertTriangle className="h-3 w-3" />
                {urgentAssetCount} 项续费预警
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleManualSync()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)] disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', syncing && 'animate-spin')} />
              <span className="hidden sm:inline">同步</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportPageMarkdown()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">导出 MD</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    '确认一键重置并清理当前全部页面与区块数据？（同步与偏好设置会保留）',
                  )
                ) {
                  void handleClearDemoOrAll();
                }
              }}
              title="一键重置并清理全部数据"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--solo-text-muted)] hover:border-[var(--solo-danger)]/50 hover:text-[var(--solo-danger)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">重置</span>
            </button>
          </div>
        </header>

        {/* 区块流主区域 */}
        <main className="solo-scroll flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
          <div
            className={cn(
              'mx-auto space-y-4 transition-all sm:space-y-5',
              (settings.layoutWidth ?? 'wide') === 'wide'
                ? 'max-w-7xl'
                : 'max-w-5xl',
            )}
          >
            {/* 小屏业务摘要胶囊（手机端可见，横向滚动不折行） */}
            {(monthlySummary || pendingBalanceTotal > 0 || urgentAssetCount > 0) ? (
              <div className="solo-scroll flex items-center gap-2 overflow-x-auto pb-0.5 md:hidden">
                {monthlySummary ? (
                  <button
                    type="button"
                    onClick={() => scrollToBlockType('metrics-brief-block')}
                    className="shrink-0 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] px-2.5 py-1.5 text-[11px] text-[var(--solo-text-muted)]"
                  >
                    本月净收入{' '}
                    <strong
                      className={cn(
                        'ml-1',
                        monthlySummary.netIncome >= 0
                          ? 'text-[var(--solo-success)]'
                          : 'text-[var(--solo-danger)]',
                      )}
                    >
                      {formatCurrency(
                        monthlySummary.netIncome,
                        monthlySummary.baseCurrency,
                        { showSign: true },
                      )}
                    </strong>
                  </button>
                ) : null}
                {pendingBalanceTotal > 0 ? (
                  <button
                    type="button"
                    onClick={() => scrollToBlockType('project-pipeline-block')}
                    className="shrink-0 rounded-lg bg-[var(--solo-warning-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--solo-warning)]"
                  >
                    待收尾款 {formatCurrency(pendingBalanceTotal, settings.defaultCurrency)}
                  </button>
                ) : null}
                {urgentAssetCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => scrollToBlockType('asset-renewal-block')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--solo-danger-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--solo-danger)]"
                  >
                    <AlertTriangle className="h-3 w-3" />
                    {urgentAssetCount} 项续费预警
                  </button>
                ) : null}
              </div>
            ) : null}
            {siteAnnouncement ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--solo-accent)]/30 bg-[var(--solo-accent-soft)] px-3.5 py-2 text-xs text-[var(--solo-text)]">
                <span>{siteAnnouncement}</span>
                <button
                  type="button"
                  onClick={() => setSiteAnnouncement('')}
                  className="shrink-0 rounded p-0.5 text-[var(--solo-text-subtle)] hover:text-[var(--solo-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {showOnboarding ? (
              <div className="rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-[var(--solo-text)]">
                      {isDemoMode
                        ? '已为你载入示例数据，3 步快速上手 BrickDesk 拼格'
                        : 'BrickDesk 拼格 · 快速上手'}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--solo-text-muted)]">
                      <span>1. 顶部胶囊直达「待收尾款」与「续费预警」</span>
                      <span>
                        2. 按 <kbd className="solo-kbd mx-0.5">{MOD_LABEL}J</kbd>{' '}
                        极速记账，按 <kbd className="solo-kbd mx-0.5">/</kbd> 插区块
                      </span>
                      <span>3. 点左下角「同步与设置」一键生成密钥防丢同步</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {isDemoMode ? (
                      <button
                        type="button"
                        onClick={() => void handleClearDemoOrAll()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--solo-danger)] hover:opacity-90"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        清空示例，开始使用
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setShowOnboarding(false);
                        try {
                          localStorage.setItem(DEMO_DISMISSED_KEY, '1');
                        } catch {
                          // 忽略
                        }
                      }}
                      className="rounded-lg border border-[var(--solo-border)] px-2.5 py-1.5 text-xs text-[var(--solo-text-muted)] hover:text-[var(--solo-text)]"
                    >
                      收起引导
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-[var(--solo-text)] sm:text-xl">
                  {currentDate} 工作台
                </h1>
                <p className="mt-1 hidden text-xs text-[var(--solo-text-subtle)] sm:block">
                  空白处按 <kbd className="solo-kbd mx-0.5">/</kbd> 插入区块 ·{' '}
                  <kbd className="solo-kbd mx-0.5">{MOD_LABEL}J</kbd> 快捷记账 ·{' '}
                  <kbd className="solo-kbd mx-0.5">{MOD_LABEL}K</kbd> 全局搜索
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--solo-accent)]/40 bg-[var(--solo-accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--solo-accent)] hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                AI 副驾
              </button>
            </div>

            {loading ? (
              <div className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-surface)] p-10 text-center text-xs text-[var(--solo-text-subtle)]">
                正在载入工作台数据...
              </div>
            ) : (
              <BlockEngine
                blocks={blocks}
                pageDate={currentDate}
                highlightedBlockId={highlightedBlockId}
                exchangeRates={settings.exchangeRates}
                monthlySummary={monthlySummary}
                onUpdateBlockData={handleUpdateBlockData}
                onUpdateBlockMeta={handleUpdateBlockMeta}
                onReorderBlocks={handleReorderBlocks}
                onInsertBlock={handleInsertBlock}
                onDeleteBlock={handleDeleteBlock}
                onExportBlock={handleExportBlock}
                onTriggerWebhook={handleTriggerWebhook}
              />
            )}
          </div>
        </main>
      </div>

      {/* 懒加载重弹窗（显著降低首屏 JS 体积） */}
      <Suspense fallback={null}>
        {searchOpen ? (
          <GlobalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            pages={pages}
            blocks={allBlocks}
            onNavigate={handleNavigate}
            onInsertBlock={(type) => void handleInsertBlock(type)}
          />
        ) : null}

        {quickOpen ? (
          <QuickCommandModal
            open={quickOpen}
            onClose={() => setQuickOpen(false)}
            defaultCurrency={settings.defaultCurrency}
            onSubmitFinance={async (cmd) => {
              await appendFinanceTransactions([{ ...cmd, source: 'quick_command' }]);
              showToast(
                `已记账：${cmd.label} ${formatCurrency(cmd.kind === 'expense' ? -cmd.amount : cmd.amount, cmd.currency, { showSign: true })}`,
                'success',
              );
            }}
            onSubmitTask={async (title) => {
              await appendFocusTasks([{ title }]);
            }}
            onSubmitNote={appendNoteMarkdown}
            onOpenAICopilot={(initialText) => {
              setAiInitialText(initialText);
              setAiOpen(true);
            }}
          />
        ) : null}

        {settingsOpen ? (
          <SettingsSyncModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onSyncCompleted={async (message, ok) => {
              showToast(message, ok ? 'success' : 'error');
              await refreshWorkspace(currentDate);
            }}
            onExportMarkdown={handleExportPageMarkdown}
            onExportJson={handleExportFullJson}
            onImportSnapshot={handleImportSnapshot}
            onLoadDemo={handleLoadDemoData}
            onClearAll={handleClearDemoOrAll}
            onShowGuide={() => setShowOnboarding(true)}
          />
        ) : null}

        {feedbackOpen ? (
          <FeedbackCommunityModal
            open={feedbackOpen}
            onClose={() => setFeedbackOpen(false)}
            endpoint={settings.selfHosted.endpoint || 'https://sync.brickdesk.cn'}
            siteConfig={siteConfig}
          />
        ) : null}

        {aiOpen ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setAiOpen(false);
            }}
          >
            <div className="relative w-full max-w-xl">
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="absolute right-3 top-3 z-10 rounded-lg p-1 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
              >
                <X className="h-4 w-4" />
              </button>
              <AICopilotPanel
                config={settings.aiCopilot}
                defaultCurrency={settings.defaultCurrency}
                initialInput={aiInitialText}
                onSaveConfig={async (next) => {
                  await handleSaveSettings({ aiCopilot: next });
                }}
                onApplyTasks={appendFocusTasks}
                onApplyTransactions={async (txs: AICopilotParsedTransaction[]) => {
                  await appendFinanceTransactions(
                    txs.map((tx) => ({ ...tx, source: 'ai' })),
                  );
                }}
                onApplyNotes={async (notes) => {
                  await appendNoteMarkdown(notes.map((n) => `- ${n}`).join('\n'));
                }}
              />
            </div>
          </div>
        ) : null}
      </Suspense>

      {/* 工作台空白处自定义右键菜单 */}
      <ContextMenu
        open={pageCtx.open}
        x={pageCtx.x}
        y={pageCtx.y}
        items={pageMenuItems}
        onClose={() => setPageCtx((prev) => ({ ...prev, open: false }))}
      />

      {/* 轻量 Toast（支持撤销操作） */}
      {toast ? (
        <div
          className={cn(
            'fixed bottom-4 left-3 right-3 z-[60] flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-[var(--solo-shadow)] sm:bottom-5 sm:left-auto sm:right-5 sm:justify-start',
            toast.tone === 'success'
              ? 'border-[var(--solo-success)]/50 bg-[var(--solo-surface-elevated)] text-[var(--solo-success)]'
              : toast.tone === 'error'
                ? 'border-[var(--solo-danger)]/50 bg-[var(--solo-surface-elevated)] text-[var(--solo-danger)]'
                : 'border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]',
          )}
        >
          <span>{toast.message}</span>
          {toast.action ? (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
              }}
              className="rounded-md bg-[var(--solo-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--solo-accent)] hover:opacity-85"
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function App() {
  const [themeMode, setThemeMode] = useState<WorkspaceSettings['theme']>(
    getInitialThemeMode,
  );

  useEffect(() => {
    void getWorkspaceSettings().then((s) => setThemeMode(s.theme));
  }, []);

  const handleThemeChange = useCallback((mode: WorkspaceSettings['theme']) => {
    setThemeMode(mode);
    void saveWorkspaceSettings({ theme: mode });
  }, []);

  return (
    <ThemeProvider value={themeMode} onChange={handleThemeChange}>
      <WorkbenchInner />
    </ThemeProvider>
  );
}
