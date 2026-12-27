import Dexie, { type EntityTable } from 'dexie';
import {
  ASSET_CATEGORY_LABELS,
  BLOCK_META_MAP,
  DEFAULT_WORKSPACE_SETTINGS,
  INCOME_CHANNEL_LABELS,
  MAX_FOCUS_TASKS,
  PROJECT_STAGE_LABELS,
  RENEWAL_CYCLE_LABELS,
  type AssetRenewalBlockData,
  type BlockDataMap,
  type BlockType,
  type ClipNoteBlockData,
  type CountdownBlockData,
  type DailyPage,
  type DailyReviewBlockData,
  type FocusBlockData,
  type FocusTaskItem,
  type ISODateString,
  type MetricsBriefBlockData,
  type ProjectPipelineBlockData,
  type QuickLinksBlockData,
  type BrickBlock,
  type WorkspaceSettings,
} from '../types/blocks.js';
import {
  SYNC_SCHEMA_VERSION,
  type SyncSnapshot,
} from '../types/sync.js';
import {
  addDays,
  calculateDaysUntilExpiry,
  calculateProjectBalance,
  formatCurrency,
  formatDurationSeconds,
  formatRenewalCycleLabel,
  getLocalDateString,
  getMonthKey,
  resolveAssetCategoryLabel,
  summarizeMetricsBrief,
} from '../utils/calculators.js';

export interface MetaRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

const META_KEY_SETTINGS = 'workspace_settings';
const META_KEY_DEVICE_ID = 'device_id';

/** 默认每日初始化的预制核心区块顺序 */
export const DEFAULT_DAILY_BLOCK_TYPES: readonly BlockType[] = [
  'focus-block',
  'project-pipeline-block',
  'asset-renewal-block',
  'metrics-brief-block',
  'daily-review-block',
] as const;

export class BrickDeskDatabase extends Dexie {
  pages!: EntityTable<DailyPage, 'date'>;
  blocks!: EntityTable<BrickBlock, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(dbName = 'brickdesk_local_db') {
    super(dbName);
    this.version(1).stores({
      pages: 'date, updatedAt',
      blocks: 'id, pageDate, type, updatedAt, [pageDate+order]',
      meta: 'key',
    });
  }
}

/** 默认单例数据库实例（Browser / Tauri / Extension 环境直接可用） */
export const db = new BrickDeskDatabase();

/* ============================
 * ID 生成与默认区块工厂
 * ============================ */

export function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  const randomPart = () =>
    Math.floor((1 + Math.random()) * 0x10000)
      .toString(16)
      .substring(1);
  return `${randomPart()}${randomPart()}-${randomPart()}-4${randomPart().slice(1)}-${randomPart()}-${randomPart()}${randomPart()}${randomPart()}`;
}

export function createDefaultBlockData<T extends BlockType>(
  type: T,
  pageDate: ISODateString = getLocalDateString(),
  options?: {
    defaultHabits?: Array<{ label: string; icon?: string }>;
    defaultCurrency?: WorkspaceSettings['defaultCurrency'];
  },
): BlockDataMap[T] {
  const nowIso = new Date().toISOString();
  const currency = options?.defaultCurrency ?? 'CNY';

  switch (type) {
    case 'focus-block': {
      const data: FocusBlockData = {
        tasks: [],
        timer: {
          mode: 'pomodoro',
          status: 'idle',
          activeTaskId: null,
          pomodoroDurationMinutes: 25,
          remainingSeconds: 25 * 60,
          elapsedSeconds: 0,
          startedAt: null,
        },
      };
      return data as BlockDataMap[T];
    }

    case 'project-pipeline-block': {
      const data: ProjectPipelineBlockData = {
        viewMode: 'board',
        defaultCurrency: currency,
        items: [],
      };
      return data as BlockDataMap[T];
    }

    case 'asset-renewal-block': {
      const data: AssetRenewalBlockData = {
        warningThresholdDays: 30,
        criticalThresholdDays: 7,
        items: [],
      };
      return data as BlockDataMap[T];
    }

    case 'metrics-brief-block': {
      const data: MetricsBriefBlockData = {
        period: pageDate,
        baseCurrency: currency,
        traffic: {
          uv: 0,
          pv: 0,
          sourceLabel: '手动录入',
          updatedAt: nowIso,
        },
        transactions: [],
        webhook: {
          enabled: false,
          endpointUrl: '',
          secretHeader: '',
          lastSyncedAt: null,
        },
      };
      return data as BlockDataMap[T];
    }

    case 'clip-note-block': {
      const data: ClipNoteBlockData = {
        markdown: '',
        tags: [],
        source: 'web',
      };
      return data as BlockDataMap[T];
    }

    case 'daily-review-block': {
      const habitDefs =
        options?.defaultHabits ?? DEFAULT_WORKSPACE_SETTINGS.defaultHabits;
      const data: DailyReviewBlockData = {
        habits: habitDefs.map((habit) => ({
          id: generateId(),
          label: habit.label,
          checked: false,
          icon: habit.icon,
        })),
        summary: '',
        mood: 'good',
      };
      return data as BlockDataMap[T];
    }

    case 'quick-links-block': {
      const data: QuickLinksBlockData = {
        items: [],
      };
      return data as BlockDataMap[T];
    }

    case 'countdown-block': {
      const data: CountdownBlockData = {
        items: [],
      };
      return data as BlockDataMap[T];
    }
  }
}

export function createBlock<T extends BlockType>(
  type: T,
  pageDate: ISODateString,
  order: number,
  options?: {
    id?: string;
    title?: string;
    collapsed?: boolean;
    data?: BlockDataMap[T];
    defaultHabits?: Array<{ label: string; icon?: string }>;
    defaultCurrency?: WorkspaceSettings['defaultCurrency'];
  },
): Extract<BrickBlock, { type: T }> {
  const nowIso = new Date().toISOString();
  const meta = BLOCK_META_MAP[type];
  const block = {
    id: options?.id ?? generateId(),
    type,
    pageDate,
    order,
    title: options?.title ?? meta.defaultTitle,
    collapsed: options?.collapsed ?? false,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    data:
      options?.data ??
      createDefaultBlockData(type, pageDate, {
        defaultHabits: options?.defaultHabits,
        defaultCurrency: options?.defaultCurrency,
      }),
  };
  return block as unknown as Extract<BrickBlock, { type: T }>;
}

/**
 * 在今日聚焦块中添加核心任务，严格限制最多 3 个
 */
export function addFocusTask(
  data: FocusBlockData,
  title: string,
  estimatedMinutes?: number,
): FocusBlockData {
  const trimmed = title.trim();
  if (!trimmed) {
    throw new Error('任务标题不能为空');
  }
  if (data.tasks.length >= MAX_FOCUS_TASKS) {
    throw new Error(`今日聚焦最多只能添加 ${MAX_FOCUS_TASKS} 个核心任务，请先聚焦完成或移除现有任务`);
  }
  const newTask: FocusTaskItem = {
    id: generateId(),
    title: trimmed,
    completed: false,
    completedAt: null,
    estimatedMinutes,
    trackedSeconds: 0,
    createdAt: new Date().toISOString(),
  };
  return {
    ...data,
    tasks: [...data.tasks, newTask],
    timer: {
      ...data.timer,
      activeTaskId: data.timer.activeTaskId ?? newTask.id,
    },
  };
}

/* ============================
 * 工作台设置与设备 ID 管理
 * ============================ */

export async function getOrCreateDeviceId(
  dbInstance: BrickDeskDatabase = db,
): Promise<string> {
  const record = await dbInstance.meta.get(META_KEY_DEVICE_ID);
  if (record && typeof record.value === 'string' && record.value.length > 0) {
    return record.value;
  }
  const deviceId = `device-${generateId()}`;
  await dbInstance.meta.put({
    key: META_KEY_DEVICE_ID,
    value: deviceId,
    updatedAt: new Date().toISOString(),
  });
  return deviceId;
}

export async function getWorkspaceSettings(
  dbInstance: BrickDeskDatabase = db,
): Promise<WorkspaceSettings> {
  const record = await dbInstance.meta.get(META_KEY_SETTINGS);
  if (!record || !record.value || typeof record.value !== 'object') {
    return {
      ...DEFAULT_WORKSPACE_SETTINGS,
      exchangeRates: { ...DEFAULT_WORKSPACE_SETTINGS.exchangeRates },
      webdav: { ...DEFAULT_WORKSPACE_SETTINGS.webdav },
      selfHosted: { ...DEFAULT_WORKSPACE_SETTINGS.selfHosted },
      aiCopilot: { ...DEFAULT_WORKSPACE_SETTINGS.aiCopilot },
      defaultHabits: DEFAULT_WORKSPACE_SETTINGS.defaultHabits.map((h) => ({ ...h })),
    };
  }
  const stored = record.value as Partial<WorkspaceSettings>;
  return {
    ...DEFAULT_WORKSPACE_SETTINGS,
    ...stored,
    exchangeRates: {
      ...DEFAULT_WORKSPACE_SETTINGS.exchangeRates,
      ...(stored.exchangeRates ?? {}),
    },
    webdav: {
      ...DEFAULT_WORKSPACE_SETTINGS.webdav,
      ...(stored.webdav ?? {}),
    },
    selfHosted: {
      ...DEFAULT_WORKSPACE_SETTINGS.selfHosted,
      ...(stored.selfHosted ?? {}),
    },
    aiCopilot: {
      ...DEFAULT_WORKSPACE_SETTINGS.aiCopilot,
      ...(stored.aiCopilot ?? {}),
    },
    defaultHabits:
      stored.defaultHabits && stored.defaultHabits.length > 0
        ? stored.defaultHabits.map((h) => ({ ...h }))
        : DEFAULT_WORKSPACE_SETTINGS.defaultHabits.map((h) => ({ ...h })),
  };
}

export async function saveWorkspaceSettings(
  patch: Partial<WorkspaceSettings>,
  dbInstance: BrickDeskDatabase = db,
): Promise<WorkspaceSettings> {
  const current = await getWorkspaceSettings(dbInstance);
  const nowIso = new Date().toISOString();
  const next: WorkspaceSettings = {
    ...current,
    ...patch,
    exchangeRates: {
      ...current.exchangeRates,
      ...(patch.exchangeRates ?? {}),
    },
    webdav: {
      ...current.webdav,
      ...(patch.webdav ?? {}),
    },
    selfHosted: {
      ...current.selfHosted,
      ...(patch.selfHosted ?? {}),
    },
    aiCopilot: {
      ...current.aiCopilot,
      ...(patch.aiCopilot ?? {}),
    },
    defaultHabits: patch.defaultHabits ?? current.defaultHabits,
    updatedAt: nowIso,
  };

  await dbInstance.meta.put({
    key: META_KEY_SETTINGS,
    value: next,
    updatedAt: nowIso,
  });
  return next;
}

/* ============================
 * Daily Note 按天自动初始化与继承
 * ============================ */

export interface DailyPageWithBlocks {
  page: DailyPage;
  blocks: BrickBlock[];
}

function formatDailyPageTitle(date: ISODateString): string {
  return `${date} 工作台`;
}

/**
 * 确保指定日期的 Daily Note 已存在；若不存在则自动初始化默认预制区块，
 * 并从最近一期历史页面自动继承“未完结接单项目”与“资产续费清单”。
 */
export async function ensureDailyPage(
  date: ISODateString = getLocalDateString(),
  dbInstance: BrickDeskDatabase = db,
): Promise<DailyPageWithBlocks> {
  const settings = await getWorkspaceSettings(dbInstance);

  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const existingPage = await dbInstance.pages.get(date);
      if (existingPage) {
        const pageBlocks = await dbInstance.blocks
          .where('pageDate')
          .equals(date)
          .toArray();
        const activeBlocks = pageBlocks
          .filter((b) => !b.deletedAt)
          .sort((a, b) => a.order - b.order);
        return { page: existingPage, blocks: activeBlocks };
      }

      // 查找最近一次历史页面用于继承持续性业务数据
      const prevPages = await dbInstance.pages
        .where('date')
        .below(date)
        .reverse()
        .limit(1)
        .toArray();
      const previousPage = prevPages[0];

      let inheritedProjects: ProjectPipelineBlockData['items'] = [];
      let inheritedAssets: AssetRenewalBlockData['items'] = [];
      let assetWarningDays = 30;
      let assetCriticalDays = 7;

      if (previousPage) {
        const prevBlocks = await dbInstance.blocks
          .where('pageDate')
          .equals(previousPage.date)
          .toArray();

        const prevProjectBlock = prevBlocks.find(
          (b): b is Extract<BrickBlock, { type: 'project-pipeline-block' }> =>
            b.type === 'project-pipeline-block' && !b.deletedAt,
        );
        if (prevProjectBlock) {
          inheritedProjects = prevProjectBlock.data.items
            .filter((item) => item.stage !== 'completed')
            .map((item) => ({ ...item }));
        }

        const prevAssetBlock = prevBlocks.find(
          (b): b is Extract<BrickBlock, { type: 'asset-renewal-block' }> =>
            b.type === 'asset-renewal-block' && !b.deletedAt,
        );
        if (prevAssetBlock) {
          assetWarningDays = prevAssetBlock.data.warningThresholdDays;
          assetCriticalDays = prevAssetBlock.data.criticalThresholdDays;
          inheritedAssets = prevAssetBlock.data.items.map((item) => ({ ...item }));
        }
      }

      const nowIso = new Date().toISOString();
      const createdBlocks: BrickBlock[] = DEFAULT_DAILY_BLOCK_TYPES.map(
        (blockType, index) => {
          if (blockType === 'project-pipeline-block') {
            return createBlock(blockType, date, index, {
              defaultCurrency: settings.defaultCurrency,
              data: {
                viewMode: 'board',
                defaultCurrency: settings.defaultCurrency,
                items: inheritedProjects,
              },
            });
          }
          if (blockType === 'asset-renewal-block') {
            return createBlock(blockType, date, index, {
              defaultCurrency: settings.defaultCurrency,
              data: {
                warningThresholdDays: assetWarningDays,
                criticalThresholdDays: assetCriticalDays,
                items: inheritedAssets,
              },
            });
          }
          return createBlock(blockType, date, index, {
            defaultHabits: settings.defaultHabits,
            defaultCurrency: settings.defaultCurrency,
          });
        },
      );

      // 若是全新数据库（没有任何历史页面），预置少量开箱即用示例提示项
      if (!previousPage) {
        const focusBlock = createdBlocks.find(
          (b): b is Extract<BrickBlock, { type: 'focus-block' }> =>
            b.type === 'focus-block',
        );
        if (focusBlock) {
          focusBlock.data = addFocusTask(
            focusBlock.data,
            '用 / 插入任意区块，或按 Cmd/Ctrl + J 快捷记账',
            25,
          );
        }

        const assetBlock = createdBlocks.find(
          (b): b is Extract<BrickBlock, { type: 'asset-renewal-block' }> =>
            b.type === 'asset-renewal-block',
        );
        if (assetBlock) {
          assetBlock.data.items.push({
            id: generateId(),
            name: '示例域名 brickdesk.cn',
            category: 'domain',
            provider: '阿里云万网',
            expiryDate: addDays(date, 21),
            renewalAmount: 35,
            currency: settings.defaultCurrency,
            cycle: 'yearly',
            autoRenew: false,
            notes: '可直接编辑或删除此示例条目',
          });
        }
      }

      const newPage: DailyPage = {
        date,
        title: formatDailyPageTitle(date),
        blockIds: createdBlocks.map((b) => b.id),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await dbInstance.pages.put(newPage);
      await dbInstance.blocks.bulkPut(createdBlocks);

      return { page: newPage, blocks: createdBlocks };
    },
  );
}

/* ============================
 * 页面与区块 CRUD 操作
 * ============================ */

export async function getDailyPageWithBlocks(
  date: ISODateString,
  dbInstance: BrickDeskDatabase = db,
): Promise<DailyPageWithBlocks | null> {
  const page = await dbInstance.pages.get(date);
  if (!page) {
    return null;
  }
  const allBlocks = await dbInstance.blocks
    .where('pageDate')
    .equals(date)
    .toArray();
  const activeBlocks = allBlocks
    .filter((b) => !b.deletedAt)
    .sort((a, b) => a.order - b.order);
  return { page, blocks: activeBlocks };
}

export async function listDailyPages(
  limit = 60,
  dbInstance: BrickDeskDatabase = db,
): Promise<DailyPage[]> {
  return dbInstance.pages
    .orderBy('date')
    .reverse()
    .limit(limit)
    .toArray();
}

export async function insertBlock<T extends BlockType>(
  pageDate: ISODateString,
  type: T,
  options?: {
    afterBlockId?: string;
    title?: string;
    data?: BlockDataMap[T];
  },
  dbInstance: BrickDeskDatabase = db,
): Promise<Extract<BrickBlock, { type: T }>> {
  const settings = await getWorkspaceSettings(dbInstance);
  await ensureDailyPage(pageDate, dbInstance);

  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const page = await dbInstance.pages.get(pageDate);
      if (!page) {
        throw new Error(`未找到日期页面：${pageDate}`);
      }
      const existingBlocks = (
        await dbInstance.blocks.where('pageDate').equals(pageDate).toArray()
      )
        .filter((b) => !b.deletedAt)
        .sort((a, b) => a.order - b.order);

      let insertIndex = existingBlocks.length;
      if (options?.afterBlockId) {
        const foundIdx = existingBlocks.findIndex(
          (b) => b.id === options.afterBlockId,
        );
        if (foundIdx >= 0) {
          insertIndex = foundIdx + 1;
        }
      }

      const newBlock = createBlock(type, pageDate, insertIndex, {
        title: options?.title,
        data: options?.data,
        defaultHabits: settings.defaultHabits,
        defaultCurrency: settings.defaultCurrency,
      });

      const nextList: BrickBlock[] = [
        ...existingBlocks.slice(0, insertIndex),
        newBlock,
        ...existingBlocks.slice(insertIndex),
      ];

      const nowIso = new Date().toISOString();
      const updatedBlocks: BrickBlock[] = nextList.map((block, idx) => ({
        ...block,
        order: idx,
        updatedAt: block.id === newBlock.id || block.order !== idx ? nowIso : block.updatedAt,
      }));

      await dbInstance.blocks.bulkPut(updatedBlocks);
      await dbInstance.pages.put({
        ...page,
        blockIds: updatedBlocks.map((b) => b.id),
        updatedAt: nowIso,
      });

      return newBlock;
    },
  );
}

export async function updateBlockData<T extends BlockType>(
  blockId: string,
  updater: (current: BlockDataMap[T]) => BlockDataMap[T],
  dbInstance: BrickDeskDatabase = db,
): Promise<BrickBlock> {
  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const block = await dbInstance.blocks.get(blockId);
      if (!block) {
        throw new Error(`未找到区块：${blockId}`);
      }
      const nowIso = new Date().toISOString();
      const nextData = updater(block.data as BlockDataMap[T]);
      const updated: BrickBlock = {
        ...block,
        data: nextData,
        updatedAt: nowIso,
      } as BrickBlock;

      await dbInstance.blocks.put(updated);
      const page = await dbInstance.pages.get(block.pageDate);
      if (page) {
        await dbInstance.pages.put({ ...page, updatedAt: nowIso });
      }
      return updated;
    },
  );
}

export async function updateBlockMeta(
  blockId: string,
  patch: Partial<Pick<BrickBlock, 'title' | 'collapsed' | 'span'>>,
  dbInstance: BrickDeskDatabase = db,
): Promise<BrickBlock> {
  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const block = await dbInstance.blocks.get(blockId);
      if (!block) {
        throw new Error(`未找到区块：${blockId}`);
      }
      const nowIso = new Date().toISOString();
      const updated: BrickBlock = {
        ...block,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.collapsed !== undefined ? { collapsed: patch.collapsed } : {}),
        ...(patch.span !== undefined ? { span: patch.span } : {}),
        updatedAt: nowIso,
      };
      await dbInstance.blocks.put(updated);
      const page = await dbInstance.pages.get(block.pageDate);
      if (page) {
        await dbInstance.pages.put({ ...page, updatedAt: nowIso });
      }
      return updated;
    },
  );
}

export async function reorderBlocks(
  pageDate: ISODateString,
  orderedBlockIds: string[],
  dbInstance: BrickDeskDatabase = db,
): Promise<BrickBlock[]> {
  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const page = await dbInstance.pages.get(pageDate);
      if (!page) {
        throw new Error(`未找到日期页面：${pageDate}`);
      }
      const activeBlocks = (
        await dbInstance.blocks.where('pageDate').equals(pageDate).toArray()
      ).filter((b) => !b.deletedAt);

      const blockMap = new Map(activeBlocks.map((b) => [b.id, b]));
      const ordered: BrickBlock[] = [];
      const seen = new Set<string>();

      for (const id of orderedBlockIds) {
        const block = blockMap.get(id);
        if (block && !seen.has(id)) {
          ordered.push(block);
          seen.add(id);
        }
      }
      for (const block of activeBlocks.sort((a, b) => a.order - b.order)) {
        if (!seen.has(block.id)) {
          ordered.push(block);
          seen.add(block.id);
        }
      }

      const nowIso = new Date().toISOString();
      const updated = ordered.map((block, index) => ({
        ...block,
        order: index,
        updatedAt: block.order !== index ? nowIso : block.updatedAt,
      }));

      await dbInstance.blocks.bulkPut(updated);
      await dbInstance.pages.put({
        ...page,
        blockIds: updated.map((b) => b.id),
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}

/**
 * 软删除区块（保留 deletedAt 时间戳以便多端 LWW 同步正确传播删除）
 */
export async function softDeleteBlock(
  blockId: string,
  dbInstance: BrickDeskDatabase = db,
): Promise<void> {
  await dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const block = await dbInstance.blocks.get(blockId);
      if (!block) {
        return;
      }
      const nowIso = new Date().toISOString();
      await dbInstance.blocks.put({
        ...block,
        deletedAt: nowIso,
        updatedAt: nowIso,
      });
      const page = await dbInstance.pages.get(block.pageDate);
      if (page) {
        await dbInstance.pages.put({
          ...page,
          blockIds: page.blockIds.filter((id) => id !== blockId),
          updatedAt: nowIso,
        });
      }
    },
  );
}

/**
 * 恢复已软删除的区块（用于前端删除后的“撤销”操作）
 */
export async function restoreBlock(
  blockId: string,
  dbInstance: BrickDeskDatabase = db,
): Promise<BrickBlock | null> {
  return dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    async () => {
      const block = await dbInstance.blocks.get(blockId);
      if (!block) {
        return null;
      }
      const nowIso = new Date().toISOString();
      const restored: BrickBlock = {
        ...block,
        deletedAt: null,
        updatedAt: nowIso,
      };
      await dbInstance.blocks.put(restored);

      const page = await dbInstance.pages.get(block.pageDate);
      if (page) {
        const activeBlocks = (
          await dbInstance.blocks.where('pageDate').equals(block.pageDate).toArray()
        )
          .filter((b) => !b.deletedAt)
          .sort((a, b) => a.order - b.order);
        await dbInstance.pages.put({
          ...page,
          blockIds: activeBlocks.map((b) => b.id),
          updatedAt: nowIso,
        });
      }
      return restored;
    },
  );
}

export async function listMetricsBlocksByMonth(
  yearMonth: string,
  dbInstance: BrickDeskDatabase = db,
): Promise<Extract<BrickBlock, { type: 'metrics-brief-block' }>[]> {
  const target = getMonthKey(yearMonth);
  const all = await dbInstance.blocks
    .where('type')
    .equals('metrics-brief-block')
    .toArray();
  return all.filter(
    (block): block is Extract<BrickBlock, { type: 'metrics-brief-block' }> =>
      block.type === 'metrics-brief-block' &&
      !block.deletedAt &&
      (getMonthKey(block.pageDate) === target ||
        getMonthKey(block.data.period) === target),
  );
}

/* ============================
 * 全库快照导入导出与 Markdown 导出
 * ============================ */

export async function exportWorkspaceSnapshot(
  dbInstance: BrickDeskDatabase = db,
): Promise<SyncSnapshot> {
  const [deviceId, pages, blocks, settings] = await Promise.all([
    getOrCreateDeviceId(dbInstance),
    dbInstance.pages.toArray(),
    dbInstance.blocks.toArray(),
    getWorkspaceSettings(dbInstance),
  ]);

  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    deviceId,
    pages,
    blocks,
    settings,
  };
}

export async function importWorkspaceSnapshot(
  snapshot: SyncSnapshot,
  mode: 'replace' | 'merge' = 'replace',
  dbInstance: BrickDeskDatabase = db,
): Promise<void> {
  await dbInstance.transaction(
    'rw',
    dbInstance.pages,
    dbInstance.blocks,
    dbInstance.meta,
    async () => {
      if (mode === 'replace') {
        await dbInstance.pages.clear();
        await dbInstance.blocks.clear();
      }
      if (snapshot.pages.length > 0) {
        await dbInstance.pages.bulkPut(snapshot.pages);
      }
      if (snapshot.blocks.length > 0) {
        await dbInstance.blocks.bulkPut(snapshot.blocks);
      }
      if (snapshot.settings) {
        await dbInstance.meta.put({
          key: META_KEY_SETTINGS,
          value: snapshot.settings,
          updatedAt: snapshot.settings.updatedAt ?? new Date().toISOString(),
        });
      }
    },
  );
}

export function renderBlockToMarkdown(
  block: BrickBlock,
  referenceDate: string = block.pageDate,
): string {
  const lines: string[] = [`## ${block.title}`];

  switch (block.type) {
    case 'focus-block': {
      if (block.data.tasks.length === 0) {
        lines.push('_暂无聚焦任务_');
      } else {
        for (const task of block.data.tasks) {
          const mark = task.completed ? 'x' : ' ';
          const tracked =
            task.trackedSeconds > 0
              ? `（已专注 ${formatDurationSeconds(task.trackedSeconds)}）`
              : '';
          lines.push(`- [${mark}] ${task.title}${tracked}`);
        }
      }
      break;
    }

    case 'project-pipeline-block': {
      if (block.data.items.length === 0) {
        lines.push('_暂无接单项目_');
      } else {
        lines.push('| 项目 | 客户 | 状态 | 总额 | 已付定金 | 待收尾款 | 截止日 |');
        lines.push('| --- | --- | --- | ---: | ---: | ---: | --- |');
        for (const item of block.data.items) {
          const balance = calculateProjectBalance(item);
          lines.push(
            `| ${item.projectName} | ${item.clientName} | ${PROJECT_STAGE_LABELS[item.stage]} | ${formatCurrency(item.totalAmount, item.currency)} | ${formatCurrency(item.depositPaid, item.currency)} | ${formatCurrency(balance, item.currency)} | ${item.dueDate} |`,
          );
        }
      }
      break;
    }

    case 'asset-renewal-block': {
      if (block.data.items.length === 0) {
        lines.push('_暂无待跟踪资产_');
      } else {
        lines.push('| 资产 | 分类 | 到期日 | 剩余天数 | 续费金额 | 周期 |');
        lines.push('| --- | --- | --- | ---: | ---: | --- |');
        for (const item of block.data.items) {
          const days = calculateDaysUntilExpiry(item.expiryDate, referenceDate);
          lines.push(
            `| ${item.name} | ${resolveAssetCategoryLabel(item.category, block.data)} | ${item.expiryDate} | ${days} 天 | ${formatCurrency(item.renewalAmount, item.currency)} | ${formatRenewalCycleLabel(item.cycle, item.customCycleDays)} |`,
          );
        }
      }
      break;
    }

    case 'metrics-brief-block': {
      const summary = summarizeMetricsBrief(block.data);
      lines.push(
        `- 流量：UV **${summary.uv}** / PV **${summary.pv}**`,
        `- 收入：${formatCurrency(summary.totalIncome, summary.baseCurrency)}`,
        `- 支出：${formatCurrency(summary.totalExpense, summary.baseCurrency)}`,
        `- 净收入：**${formatCurrency(summary.netIncome, summary.baseCurrency)}**`,
      );
      if (block.data.transactions.length > 0) {
        lines.push('', '| 类型 | 渠道 | 说明 | 金额 |');
        lines.push('| --- | --- | --- | ---: |');
        for (const tx of block.data.transactions) {
          const typeLabel = tx.kind === 'income' ? '收入' : '支出';
          lines.push(
            `| ${typeLabel} | ${INCOME_CHANNEL_LABELS[tx.channel]} | ${tx.label} | ${formatCurrency(tx.kind === 'expense' ? -Math.abs(tx.amount) : Math.abs(tx.amount), tx.currency)} |`,
          );
        }
      }
      break;
    }

    case 'clip-note-block': {
      if (block.data.linkPreview) {
        lines.push(
          `> 来源：[${block.data.linkPreview.title}](${block.data.linkPreview.url})`,
        );
        if (block.data.linkPreview.excerpt) {
          lines.push(`> ${block.data.linkPreview.excerpt}`);
        }
        lines.push('');
      }
      if (block.data.markdown.trim()) {
        lines.push(block.data.markdown.trim());
      } else if (!block.data.linkPreview) {
        lines.push('_空笔记_');
      }
      if (block.data.tags.length > 0) {
        lines.push('', `标签：${block.data.tags.map((t) => `#${t}`).join(' ')}`);
      }
      break;
    }

    case 'daily-review-block': {
      for (const habit of block.data.habits) {
        lines.push(`- [${habit.checked ? 'x' : ' '}] ${habit.label}`);
      }
      if (block.data.summary.trim()) {
        lines.push('', `> 今日总结：${block.data.summary.trim()}`);
      }
      break;
    }

    case 'quick-links-block': {
      if (block.data.items.length === 0) {
        lines.push('_暂无常用入口_');
      } else {
        for (const item of block.data.items) {
          const groupPrefix = item.group?.trim() ? `[${item.group.trim()}] ` : '';
          lines.push(`- ${groupPrefix}[${item.title}](${item.url})`);
        }
      }
      break;
    }

    case 'countdown-block': {
      if (block.data.items.length === 0) {
        lines.push('_暂无倒计时_');
      } else {
        for (const item of block.data.items) {
          const days = calculateDaysUntilExpiry(item.targetDate, referenceDate);
          const status =
            days < 0 ? `已过去 ${Math.abs(days)} 天` : days === 0 ? '就是今天' : `剩 ${days} 天`;
          lines.push(`- **${item.title}**（${item.targetDate} · ${status}）`);
        }
      }
      break;
    }
  }

  return lines.join('\n');
}

/**
 * 将指定日期页面导出为标准 Markdown 文档
 */
export async function exportPageToMarkdown(
  date: ISODateString,
  dbInstance: BrickDeskDatabase = db,
): Promise<string> {
  const result = await getDailyPageWithBlocks(date, dbInstance);
  if (!result) {
    throw new Error(`未找到日期页面：${date}`);
  }
  const sections = result.blocks.map((block) =>
    renderBlockToMarkdown(block, result.page.date),
  );
  return [`# ${result.page.title}`, '', ...sections].join('\n\n');
}

/**
 * 预填一组示例演示数据，帮助新用户 3 秒上手理解工作台价值
 */
export async function seedDemoWorkspace(
  date: ISODateString = getLocalDateString(),
  dbInstance: BrickDeskDatabase = db,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const focus = createBlock('focus-block', date, 0, {
    data: {
      tasks: [
        {
          id: generateId(),
          title: '催收「星河官网改版」项目尾款 ¥4,500',
          completed: false,
          estimatedMinutes: 25,
          trackedSeconds: 0,
          createdAt: nowIso,
        },
        {
          id: generateId(),
          title: '给 example.cn 续费并检查 SSL 证书',
          completed: false,
          estimatedMinutes: 20,
          trackedSeconds: 300,
          createdAt: nowIso,
        },
        {
          id: generateId(),
          title: '按 Ctrl+J 体验快捷记账：+500 定制尾款',
          completed: true,
          completedAt: nowIso,
          estimatedMinutes: 10,
          trackedSeconds: 180,
          createdAt: nowIso,
        },
      ],
      timer: {
        mode: 'pomodoro',
        status: 'idle',
        activeTaskId: null,
        pomodoroDurationMinutes: 25,
        remainingSeconds: 25 * 60,
        elapsedSeconds: 0,
        startedAt: null,
      },
    },
  });
  focus.span = 'full';

  const metrics = createBlock('metrics-brief-block', date, 1, {
    data: {
      period: date,
      baseCurrency: 'CNY',
      traffic: {
        uv: 1280,
        pv: 3420,
        sourceLabel: '示例数据',
        updatedAt: nowIso,
      },
      transactions: [
        {
          id: generateId(),
          kind: 'income',
          channel: 'freelance',
          label: 'Landing Page 定制首款',
          amount: 3500,
          currency: 'CNY',
          occurredAt: nowIso,
          source: 'manual',
        },
        {
          id: generateId(),
          kind: 'income',
          channel: 'saas',
          label: '小工具月度订阅',
          amount: 680,
          currency: 'CNY',
          occurredAt: nowIso,
          source: 'manual',
        },
        {
          id: generateId(),
          kind: 'expense',
          channel: 'other',
          label: '云服务器续费',
          amount: 198,
          currency: 'CNY',
          occurredAt: nowIso,
          source: 'quick_command',
        },
      ],
      webhook: { enabled: false, endpointUrl: '', secretHeader: '', lastSyncedAt: null },
    },
  });
  metrics.span = 'half';

  const pipeline = createBlock('project-pipeline-block', date, 2, {
    data: {
      viewMode: 'board',
      defaultCurrency: 'CNY',
      items: [
        {
          id: generateId(),
          projectName: '星河官网改版',
          clientName: '星河科技',
          stage: 'awaiting_balance',
          currency: 'CNY',
          totalAmount: 9000,
          depositPaid: 4500,
          dueDate: addDays(date, 2),
          notes: '已验收上线，待本周收齐尾款',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: generateId(),
          projectName: '预约小程序 V2',
          clientName: '青屿工作室',
          stage: 'developing',
          currency: 'CNY',
          totalAmount: 12000,
          depositPaid: 6000,
          dueDate: addDays(date, 14),
          notes: '核心预约流已完成 70%',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: generateId(),
          projectName: '品牌落地页设计',
          clientName: '林木咨询',
          stage: 'communicating',
          currency: 'CNY',
          totalAmount: 5500,
          depositPaid: 0,
          dueDate: addDays(date, 25),
          notes: '待确认报价方案',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    },
  });
  pipeline.span = 'full';

  const assets = createBlock('asset-renewal-block', date, 3, {
    data: {
      warningThresholdDays: 30,
      criticalThresholdDays: 7,
      items: [
        {
          id: generateId(),
          name: 'example.cn 主域名',
          category: 'domain',
          provider: '阿里云万网',
          expiryDate: addDays(date, 5),
          renewalAmount: 35,
          currency: 'CNY',
          cycle: 'yearly',
          autoRenew: false,
          notes: '红标预警示例：7 天内到期',
        },
        {
          id: generateId(),
          name: '杭州生产云服务器 2C4G',
          category: 'server',
          provider: '腾讯云',
          expiryDate: addDays(date, 18),
          renewalAmount: 480,
          currency: 'CNY',
          cycle: 'yearly',
          autoRenew: false,
          notes: '黄标预警示例：30 天内到期',
        },
        {
          id: generateId(),
          name: 'AI 接口额度包',
          category: 'api_quota',
          provider: '硅基流动',
          expiryDate: addDays(date, 90),
          renewalAmount: 100,
          currency: 'CNY',
          cycle: 'quarterly',
          autoRenew: false,
        },
      ],
    },
  });
  assets.span = 'full';

  const clip = createBlock('clip-note-block', date, 4, {
    data: {
      markdown:
        '### 快捷操作速查\n- 按 `/` 插入新区块\n- 按 `Ctrl + J` 快速记账（如 `+500 尾款`）\n- 按 `Ctrl + K` 全局搜索所有日期内容\n\n> 提示：满意后可点击顶部「清空示例」开始正式记录。',
      tags: ['示例', '速查'],
      source: 'web',
    },
  });
  clip.span = 'half';

  const review = createBlock('daily-review-block', date, 5, {
    data: {
      habits: [
        { id: generateId(), label: '代码提交', checked: true, icon: 'GitCommitHorizontal' },
        { id: generateId(), label: '内容发布', checked: false, icon: 'PenSquare' },
        { id: generateId(), label: '运动 30 分钟', checked: true, icon: 'Dumbbell' },
      ],
      summary: '聚焦核心 3 件事，先收尾款再开新坑。',
      mood: 'good',
    },
  });
  review.span = 'half';

  const demoBlocks: BrickBlock[] = [focus, metrics, pipeline, assets, clip, review];
  await dbInstance.transaction('rw', dbInstance.pages, dbInstance.blocks, async () => {
    await dbInstance.pages.clear();
    await dbInstance.blocks.clear();
    await dbInstance.blocks.bulkPut(demoBlocks);
    await dbInstance.pages.put({
      date,
      title: `${date} 工作台`,
      blockIds: demoBlocks.map((b) => b.id),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });
}

/**
 * 清空全部页面与区块（保留偏好与同步配置），重新初始化空白当日页
 */
export async function clearAllWorkspaceData(
  date: ISODateString = getLocalDateString(),
  dbInstance: BrickDeskDatabase = db,
): Promise<void> {
  await dbInstance.transaction('rw', dbInstance.pages, dbInstance.blocks, async () => {
    await dbInstance.pages.clear();
    await dbInstance.blocks.clear();
  });
  await ensureDailyPage(date, dbInstance);
}
