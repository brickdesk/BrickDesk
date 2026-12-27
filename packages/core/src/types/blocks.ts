export type CurrencyCode = 'CNY' | 'USD' | 'HKD' | 'EUR' | 'JPY';

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  CNY: '¥',
  USD: '$',
  HKD: 'HK$',
  EUR: '€',
  JPY: 'JP¥',
};

/**
 * 以人民币（CNY）为基准的默认参考汇率（1 外币 = N CNY）
 * 用户可在工作台设置中覆盖。
 */
export const DEFAULT_EXCHANGE_RATES: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.2,
  HKD: 0.92,
  EUR: 7.85,
  JPY: 0.048,
};

/** 本地日期字符串，格式 YYYY-MM-DD */
export type ISODateString = string;

/** ISO-8601 时间戳字符串 */
export type ISODateTimeString = string;

export type BlockType =
  | 'focus-block'
  | 'project-pipeline-block'
  | 'asset-renewal-block'
  | 'metrics-brief-block'
  | 'clip-note-block'
  | 'daily-review-block'
  | 'quick-links-block'
  | 'countdown-block';

export interface BaseBlock<TType extends BlockType, TData> {
  id: string;
  type: TType;
  pageDate: ISODateString;
  order: number;
  title: string;
  collapsed: boolean;
  /** 大屏布局宽度：half（50% 双列）或 full（100% 通栏） */
  span?: 'full' | 'half';
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
  deletedAt?: ISODateTimeString | null;
  data: TData;
}

/* ===========================
 * 1. focus-block（今日聚焦块）
 * =========================== */

export const MAX_FOCUS_TASKS = 3;

export type FocusTimerMode = 'pomodoro' | 'stopwatch';
export type FocusTimerStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface FocusTaskItem {
  id: string;
  title: string;
  completed: boolean;
  completedAt?: ISODateTimeString | null;
  estimatedMinutes?: number;
  /** 已累计专注时长（秒） */
  trackedSeconds: number;
  createdAt: ISODateTimeString;
}

export interface FocusTimerState {
  mode: FocusTimerMode;
  status: FocusTimerStatus;
  activeTaskId: string | null;
  /** 番茄钟默认时长（分钟） */
  pomodoroDurationMinutes: number;
  /** 番茄钟剩余秒数 */
  remainingSeconds: number;
  /** 正计时已走秒数 */
  elapsedSeconds: number;
  /** 最近一次开始计时的时间戳，用于跨刷新恢复 */
  startedAt: ISODateTimeString | null;
}

export interface FocusBlockData {
  tasks: FocusTaskItem[];
  timer: FocusTimerState;
}

export type FocusBlock = BaseBlock<'focus-block', FocusBlockData>;

/* ======================================
 * 2. project-pipeline-block（接单/项目进度块）
 * ====================================== */

export type ProjectStage =
  | 'communicating'
  | 'developing'
  | 'awaiting_balance'
  | 'completed';

export const PROJECT_STAGE_ORDER: readonly ProjectStage[] = [
  'communicating',
  'developing',
  'awaiting_balance',
  'completed',
] as const;

export const PROJECT_STAGE_LABELS: Record<ProjectStage, string> = {
  communicating: '沟通中',
  developing: '开发中',
  awaiting_balance: '待收尾款',
  completed: '已完结',
};

export interface ProjectPipelineItem {
  id: string;
  projectName: string;
  clientName: string;
  stage: ProjectStage;
  currency: CurrencyCode;
  totalAmount: number;
  depositPaid: number;
  dueDate: ISODateString;
  notes?: string;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface ProjectPipelineBlockData {
  viewMode: 'board' | 'list';
  defaultCurrency: CurrencyCode;
  items: ProjectPipelineItem[];
}

export type ProjectPipelineBlock = BaseBlock<
  'project-pipeline-block',
  ProjectPipelineBlockData
>;

/* ============================================
 * 3. asset-renewal-block（域名/服务器/订阅续费提醒块）
 * ============================================ */

export type BuiltinAssetCategory =
  | 'domain'
  | 'server'
  | 'ai_subscription'
  | 'api_quota'
  | 'saas'
  | 'ssl_cert'
  | 'other';

export type AssetCategory = BuiltinAssetCategory | (string & {});

export const ASSET_CATEGORY_LABELS: Record<BuiltinAssetCategory, string> = {
  domain: '域名',
  server: '服务器',
  ai_subscription: 'AI 订阅',
  api_quota: 'API 额度',
  saas: 'SaaS 订阅',
  ssl_cert: 'SSL 证书',
  other: '其他资产',
};

export interface CustomAssetCategory {
  id: string;
  label: string;
}

export type RenewalCycle =
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'biennial'
  | 'triennial'
  | 'quinquennial'
  | 'decennial'
  | 'one_time'
  | 'custom';

export const RENEWAL_CYCLE_LABELS: Record<RenewalCycle, string> = {
  monthly: '按月',
  quarterly: '按季',
  yearly: '按年',
  biennial: '2 年',
  triennial: '3 年',
  quinquennial: '5 年',
  decennial: '10 年',
  one_time: '一次性',
  custom: '自定义周期',
};

export interface AssetRenewalItem {
  id: string;
  name: string;
  category: AssetCategory;
  provider?: string;
  expiryDate: ISODateString;
  renewalAmount: number;
  currency: CurrencyCode;
  cycle: RenewalCycle;
  /** 当 cycle 为 custom 时的周期天数 */
  customCycleDays?: number;
  autoRenew: boolean;
  notes?: string;
}

export interface AssetRenewalBlockData {
  /** 黄标预警阈值（天），默认 30 */
  warningThresholdDays: number;
  /** 红标预警阈值（天），默认 7 */
  criticalThresholdDays: number;
  /** 用户手动新增的自定义分类 */
  customCategories?: CustomAssetCategory[];
  /** 对内置或已有分类名称的覆盖重命名 */
  categoryLabelOverrides?: Record<string, string>;
  items: AssetRenewalItem[];
}

export type AssetRenewalBlock = BaseBlock<
  'asset-renewal-block',
  AssetRenewalBlockData
>;

/* ========================================
 * 4. metrics-brief-block（每日流量与收入简报块）
 * ======================================== */

export type IncomeChannel =
  | 'freelance'
  | 'ads'
  | 'sponsorship'
  | 'saas'
  | 'other';

export const INCOME_CHANNEL_LABELS: Record<IncomeChannel, string> = {
  freelance: '接单',
  ads: '广告',
  sponsorship: '赞赏',
  saas: 'SaaS',
  other: '其他',
};

export type TransactionKind = 'income' | 'expense';
export type TransactionSource = 'manual' | 'quick_command' | 'webhook' | 'ai';

export interface TransactionEntry {
  id: string;
  kind: TransactionKind;
  channel: IncomeChannel;
  label: string;
  amount: number;
  currency: CurrencyCode;
  occurredAt: ISODateTimeString;
  source: TransactionSource;
  note?: string;
}

export interface TrafficSnapshot {
  uv: number;
  pv: number;
  sourceLabel?: string;
  updatedAt: ISODateTimeString;
}

export interface WebhookSlotConfig {
  enabled: boolean;
  endpointUrl?: string;
  secretHeader?: string;
  lastSyncedAt?: ISODateTimeString | null;
}

export interface MetricsBriefBlockData {
  /** 统计周期，如 YYYY-MM-DD（日）或 YYYY-MM（月） */
  period: string;
  baseCurrency: CurrencyCode;
  traffic: TrafficSnapshot;
  transactions: TransactionEntry[];
  webhook?: WebhookSlotConfig;
}

export type MetricsBriefBlock = BaseBlock<
  'metrics-brief-block',
  MetricsBriefBlockData
>;

/* =======================================
 * 5. clip-note-block（灵感/剪藏与 Markdown 笔记块）
 * ======================================= */

export type ClipSource = 'web' | 'desktop' | 'extension';

export interface ClipLinkPreview {
  url: string;
  title: string;
  siteName?: string;
  faviconUrl?: string;
  excerpt?: string;
  clippedAt: ISODateTimeString;
}

export interface ClipNoteBlockData {
  markdown: string;
  tags: string[];
  source: ClipSource;
  linkPreview?: ClipLinkPreview;
}

export type ClipNoteBlock = BaseBlock<'clip-note-block', ClipNoteBlockData>;

/* ======================================
 * 6. daily-review-block（轻量复盘与习惯打卡块）
 * ====================================== */

export type DailyReviewMood = 'great' | 'good' | 'neutral' | 'tired' | 'bad';

export interface HabitCheckItem {
  id: string;
  label: string;
  checked: boolean;
  icon?: string;
}

export interface DailyReviewBlockData {
  habits: HabitCheckItem[];
  summary: string;
  mood?: DailyReviewMood;
}

export type DailyReviewBlock = BaseBlock<
  'daily-review-block',
  DailyReviewBlockData
>;

/* ======================================
 * 7. quick-links-block（常用入口与快捷书签）
 * ====================================== */

export interface QuickLinkItem {
  id: string;
  title: string;
  url: string;
  group?: string;
}

export interface QuickLinksBlockData {
  items: QuickLinkItem[];
}

export type QuickLinksBlock = BaseBlock<'quick-links-block', QuickLinksBlockData>;

/* ======================================
 * 8. countdown-block（重要倒计时与里程碑）
 * ====================================== */

export interface CountdownItem {
  id: string;
  title: string;
  targetDate: ISODateString;
  tag?: string;
  note?: string;
}

export interface CountdownBlockData {
  items: CountdownItem[];
}

export type CountdownBlock = BaseBlock<'countdown-block', CountdownBlockData>;

/* ============================
 * 判别联合类型与区块元数据注册表
 * ============================ */

export type BrickBlock =
  | FocusBlock
  | ProjectPipelineBlock
  | AssetRenewalBlock
  | MetricsBriefBlock
  | ClipNoteBlock
  | DailyReviewBlock
  | QuickLinksBlock
  | CountdownBlock;

export interface BlockDataMap {
  'focus-block': FocusBlockData;
  'project-pipeline-block': ProjectPipelineBlockData;
  'asset-renewal-block': AssetRenewalBlockData;
  'metrics-brief-block': MetricsBriefBlockData;
  'clip-note-block': ClipNoteBlockData;
  'daily-review-block': DailyReviewBlockData;
  'quick-links-block': QuickLinksBlockData;
  'countdown-block': CountdownBlockData;
}

export type BlockByType<T extends BlockType> = Extract<BrickBlock, { type: T }>;

export interface BlockMeta {
  type: BlockType;
  name: string;
  englishName: string;
  /** 拼音首字母，用于 `/` 命令菜单秒搜 */
  pinyin: string;
  keywords: string[];
  defaultTitle: string;
  /** Lucide 图标名 */
  icon: string;
  description: string;
}

export const BLOCK_META_LIST: readonly BlockMeta[] = [
  {
    type: 'focus-block',
    name: '今日聚焦',
    englishName: 'Focus Block',
    pinyin: 'jrjj',
    keywords: ['focus', 'todo', 'task', 'pomodoro', '聚焦', '待办', '番茄钟'],
    defaultTitle: '今日聚焦（最多 3 件核心任务）',
    icon: 'Target',
    description: '强制聚焦最多 3 个高优任务，内置番茄钟与正计时工时统计',
  },
  {
    type: 'project-pipeline-block',
    name: '接单进度',
    englishName: 'Project Pipeline',
    pinyin: 'jdjd',
    keywords: ['project', 'client', 'balance', 'pipeline', '接单', '项目', '尾款', '客户'],
    defaultTitle: '接单 / 项目进度与尾款',
    icon: 'Kanban',
    description: '跟踪沟通中到已完结全流程，自动计算并高亮待收尾款',
  },
  {
    type: 'asset-renewal-block',
    name: '资产续费',
    englishName: 'Asset Renewal',
    pinyin: 'zcxf',
    keywords: ['asset', 'domain', 'server', 'renewal', '域名', '服务器', '续费', '订阅'],
    defaultTitle: '域名 / 服务器 / 订阅续费提醒',
    icon: 'ShieldAlert',
    description: '自动计算距到期天数，30 天黄标、7 天红标预警',
  },
  {
    type: 'metrics-brief-block',
    name: '流量与收入',
    englishName: 'Metrics Brief',
    pinyin: 'llsr',
    keywords: ['metrics', 'income', 'expense', 'uv', 'pv', '流量', '收入', '记账', '简报'],
    defaultTitle: '每日流量与收入简报',
    icon: 'TrendingUp',
    description: '记录 UV/PV 与多渠道收支，自动汇总本月净收入',
  },
  {
    type: 'clip-note-block',
    name: '灵感剪藏',
    englishName: 'Clip Note',
    pinyin: 'lgjc',
    keywords: ['clip', 'note', 'markdown', 'link', '灵感', '剪藏', '笔记', '代码'],
    defaultTitle: '灵感剪藏与 Markdown 笔记',
    icon: 'BookmarkPlus',
    description: '支持 Markdown 实时渲染、代码块复制与网页剪藏外链卡片',
  },
  {
    type: 'daily-review-block',
    name: '轻量复盘',
    englishName: 'Daily Review',
    pinyin: 'qpfp',
    keywords: ['review', 'habit', 'checkin', '复盘', '打卡', '习惯', '总结'],
    defaultTitle: '轻量复盘与习惯打卡',
    icon: 'CheckCircle2',
    description: '极简布尔习惯打卡与一句话今日总结',
  },
  {
    type: 'quick-links-block',
    name: '常用入口',
    englishName: 'Quick Links',
    pinyin: 'cyrk',
    keywords: ['link', 'bookmark', 'nav', '入口', '书签', '网址', '面板', '后台'],
    defaultTitle: '常用入口与快捷导航',
    icon: 'Link2',
    description: '收纳域名商、服务器面板、收款与统计等高频网址，一键直达',
  },
  {
    type: 'countdown-block',
    name: '里程碑倒计时',
    englishName: 'Countdown',
    pinyin: 'djs',
    keywords: ['countdown', 'deadline', 'milestone', '倒计时', '截止', '里程碑', '发布'],
    defaultTitle: '重要节点与倒计时',
    icon: 'Hourglass',
    description: '跟踪产品发布、交付节点与重要日程，自动计算剩余天数',
  },
] as const;

export const BLOCK_META_MAP: Record<BlockType, BlockMeta> = BLOCK_META_LIST.reduce(
  (acc, meta) => {
    acc[meta.type] = meta;
    return acc;
  },
  {} as Record<BlockType, BlockMeta>,
);

/* ============================
 * 页面与工作台配置 Schema
 * ============================ */

export interface DailyPage {
  /** 主键，格式 YYYY-MM-DD */
  date: ISODateString;
  title: string;
  /** 按展示顺序排列的活跃区块 ID 列表 */
  blockIds: string[];
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export type ThemeMode = 'dark' | 'light' | 'system';

export interface WebDAVConfig {
  enabled: boolean;
  /** 例如坚果云：https://dav.jianguoyun.com/dav/ */
  endpoint: string;
  username: string;
  /** 应用专用密码 */
  password: string;
  /** 云端目录路径，默认 BrickDesk */
  remoteDir: string;
  /** 快照文件名，默认 brickdesk-snapshot.json */
  filename: string;
  /** 是否使用端到端 AES-GCM 加密快照 */
  encryptSnapshot: boolean;
  /** 端到端加密口令（encryptSnapshot 为 true 时必填） */
  encryptionPassphrase: string;
  /** 自动同步间隔（分钟），0 表示仅手动 */
  autoSyncIntervalMinutes: number;
  lastSyncAt: ISODateTimeString | null;
}

export interface SelfHostedSyncConfig {
  enabled: boolean;
  /** 自建同步服务端 Base URL */
  endpoint: string;
  /** Sync Key（同步密钥） */
  syncKey: string;
  /** 绑定邮箱（用于验证码鉴权） */
  email: string;
  /** 最近一次同步游标 */
  cursor: string | null;
  /** 自动同步间隔（分钟），0 表示仅手动 */
  autoSyncIntervalMinutes?: number;
  lastSyncAt: ISODateTimeString | null;
}

export type AICopilotProviderPreset =
  | 'siliconflow'
  | 'bailian'
  | 'zhipu'
  | 'custom';

export interface AICopilotConfig {
  enabled: boolean;
  provider: AICopilotProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
}

export interface WorkspaceSettings {
  theme: ThemeMode;
  defaultCurrency: CurrencyCode;
  exchangeRates: Record<CurrencyCode, number>;
  /** 工作台内容区宽度偏好 */
  layoutWidth?: 'normal' | 'wide';
  activeSyncProvider: 'webdav' | 'self-hosted';
  webdav: WebDAVConfig;
  selfHosted: SelfHostedSyncConfig;
  aiCopilot: AICopilotConfig;
  defaultHabits: Array<{ label: string; icon?: string }>;
  updatedAt: ISODateTimeString;
}

export const AI_PROVIDER_DEFAULTS: Record<
  AICopilotProviderPreset,
  { label: string; baseUrl: string; defaultModel: string }
> = {
  siliconflow: {
    label: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
  },
  bailian: {
    label: '阿里云百炼 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  zhipu: {
    label: '智谱 AI (BigModel)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
  },
  custom: {
    label: '自定义兼容接口',
    baseUrl: '',
    defaultModel: '',
  },
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  theme: 'system',
  defaultCurrency: 'CNY',
  exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
  layoutWidth: 'wide',
  activeSyncProvider: 'webdav',
  webdav: {
    enabled: false,
    endpoint: 'https://dav.jianguoyun.com/dav/',
    username: '',
    password: '',
    remoteDir: 'BrickDesk',
    filename: 'brickdesk-snapshot.json',
    encryptSnapshot: true,
    encryptionPassphrase: '',
    autoSyncIntervalMinutes: 15,
    lastSyncAt: null,
  },
  selfHosted: {
    enabled: false,
    endpoint: 'https://sync.brickdesk.cn',
    syncKey: '',
    email: '',
    cursor: null,
    autoSyncIntervalMinutes: 5,
    lastSyncAt: null,
  },
  aiCopilot: {
    enabled: false,
    provider: 'siliconflow',
    baseUrl: AI_PROVIDER_DEFAULTS.siliconflow.baseUrl,
    apiKey: '',
    model: AI_PROVIDER_DEFAULTS.siliconflow.defaultModel,
    temperature: 0.2,
  },
  defaultHabits: [
    { label: '代码提交', icon: 'GitCommitHorizontal' },
    { label: '内容发布', icon: 'PenSquare' },
    { label: '运动 30 分钟', icon: 'Dumbbell' },
  ],
  updatedAt: '2026-01-01T00:00:00.000Z',
};
