import type {
  SelfHostedSyncDeltaRequest,
  SelfHostedSyncDeltaResponse,
  SyncSnapshot,
} from '@brickdesk/core';

export const SYNC_SCHEMA_VERSION = 1;

export interface SiteConfigData {
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  announcement: string;
  analyticsHeadHtml: string;
  telegramUrl: string;
  wechatGroupInfo: string;
  wechatQrUrl: string;
  qqGroupInfo: string;
  updatedAt: string;
}

export const DEFAULT_SITE_CONFIG: SiteConfigData = {
  seoTitle: 'BrickDesk 拼格 — 一人公司与独立开发者工作台',
  seoDescription:
    '轻量级本地优先个人效率工作台，一屏闭环处理今日聚焦、接单尾款、资产续费、流量与收入简报、灵感剪藏与复盘。',
  seoKeywords:
    'BrickDesk,拼格,一人公司,独立开发者,工作台,接单管理,资产续费,番茄钟,待办清单',
  announcement:
    '数据默认保存在本机，点左下角「同步与备份」一键生成专属密钥，可防丢并多端自动同步。',
  analyticsHeadHtml: '',
  telegramUrl: '',
  wechatGroupInfo: '',
  wechatQrUrl: '',
  qqGroupInfo: '',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

export interface AccountSummary {
  syncKey: string;
  email: string | null;
  label: string | null;
  createdAt: string;
  lastSyncAt: string | null;
  pageCount: number;
  blockCount: number;
}

export type FeedbackCategory = 'bug' | 'feature' | 'general';
export type FeedbackStatus = 'new' | 'read' | 'resolved';

export interface FeedbackRecord {
  id: string;
  name: string | null;
  contact: string | null;
  category: FeedbackCategory;
  content: string;
  pageUrl: string | null;
  status: FeedbackStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFeedbackInput {
  name?: string;
  contact?: string;
  category?: FeedbackCategory;
  content: string;
  pageUrl?: string;
}

export interface UpdateFeedbackInput {
  status?: FeedbackStatus;
  adminNote?: string | null;
}

export interface AdminStats {
  accountCount: number;
  pageCount: number;
  blockCount: number;
  feedbackTotal: number;
  feedbackNew: number;
}

export function parseTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

export function maskSyncKey(syncKey: string): string {
  if (syncKey.length <= 12) return `${syncKey.slice(0, 4)}***`;
  return `${syncKey.slice(0, 7)}...${syncKey.slice(-4)}`;
}

/**
 * 统一异步存储接口（同时由 Cloudflare D1 与 Node.js SQLite 实现）
 */
export interface RuntimeIntegrationsConfig {
  resendApiKey: string;
  mailFrom: string;
  adminNotifyEmail: string;
  mailWebhookUrl: string;
  mailWebhookToken: string;
  notifyWebhookUrl: string;
  adminAiBaseUrl: string;
  adminAiApiKey: string;
  adminAiModel: string;
  updatedAt: string;
}

export const DEFAULT_RUNTIME_INTEGRATIONS: RuntimeIntegrationsConfig = {
  resendApiKey: '',
  mailFrom: '',
  adminNotifyEmail: '',
  mailWebhookUrl: '',
  mailWebhookToken: '',
  notifyWebhookUrl: '',
  adminAiBaseUrl: '',
  adminAiApiKey: '',
  adminAiModel: '',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

export interface ISyncStore {
  readonly driver: 'd1' | 'sqlite';

  createOrUpdateEmailCode(
    email: string,
    code: string,
    ttlSeconds?: number,
  ): Promise<void>;

  verifyEmailCodeAndIssueSyncKey(
    email: string,
    code: string,
  ): Promise<{ ok: true; syncKey: string } | { ok: false; message: string }>;

  createQuickAccount(label?: string): Promise<{ syncKey: string; createdAt: string }>;

  validateSyncKey(syncKey: string): Promise<boolean>;

  applyDelta(
    syncKey: string,
    req: SelfHostedSyncDeltaRequest,
  ): Promise<SelfHostedSyncDeltaResponse>;

  getFullSnapshot(syncKey: string): Promise<SyncSnapshot | null>;

  replaceFullSnapshot(syncKey: string, snapshot: SyncSnapshot): Promise<void>;

  getAdminStats(): Promise<AdminStats>;

  listAccounts(): Promise<AccountSummary[]>;

  revokeAccount(syncKey: string): Promise<boolean>;

  getSiteConfig(): Promise<SiteConfigData>;

  saveSiteConfig(patch: Partial<SiteConfigData>): Promise<SiteConfigData>;

  getRuntimeIntegrations(): Promise<RuntimeIntegrationsConfig>;

  saveRuntimeIntegrations(
    patch: Partial<RuntimeIntegrationsConfig>,
  ): Promise<RuntimeIntegrationsConfig>;

  createFeedback(input: CreateFeedbackInput): Promise<FeedbackRecord>;

  listFeedback(status?: FeedbackStatus): Promise<FeedbackRecord[]>;

  updateFeedback(
    id: string,
    patch: UpdateFeedbackInput,
  ): Promise<FeedbackRecord | null>;

  deleteFeedback(id: string): Promise<boolean>;

  close?(): void;
}
