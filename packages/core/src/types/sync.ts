import type {
  DailyPage,
  ISODateTimeString,
  BrickBlock,
  WorkspaceSettings,
} from './blocks.js';

export const SYNC_SCHEMA_VERSION = 1;

export type SyncProviderType = 'webdav' | 'self-hosted';

/**
 * Web Crypto API AES-GCM 端到端加密信封
 */
export interface EncryptedEnvelope {
  __brickdeskEncrypted: true;
  version: 1;
  algorithm: 'AES-GCM';
  kdf: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  /** Base64 编码的 16 字节随机盐 */
  salt: string;
  /** Base64 编码的 12 字节随机 IV */
  iv: string;
  /** Base64 编码的密文 */
  ciphertext: string;
  encryptedAt: ISODateTimeString;
}

/**
 * 全库同步快照（支持本地 JSON 导入导出、WebDAV 同步、自建服务端同步）
 */
export interface SyncSnapshot {
  schemaVersion: number;
  exportedAt: ISODateTimeString;
  deviceId: string;
  pages: DailyPage[];
  blocks: BrickBlock[];
  settings?: WorkspaceSettings;
}

export interface SyncMergeStats {
  pagesAdded: number;
  pagesUpdated: number;
  pagesUnchanged: number;
  blocksAdded: number;
  blocksUpdated: number;
  blocksUnchanged: number;
  conflictsResolvedByRemote: number;
  conflictsResolvedByLocal: number;
}

export interface SyncMergeResult {
  merged: SyncSnapshot;
  stats: SyncMergeStats;
}

export interface SyncConnectionTestResult {
  ok: boolean;
  message: string;
  statusCode?: number;
  latencyMs?: number;
}

export interface SyncRunResult {
  ok: boolean;
  provider: SyncProviderType;
  syncedAt: ISODateTimeString;
  pushed: boolean;
  pulled: boolean;
  stats?: SyncMergeStats;
  message: string;
  error?: string;
}

export interface SyncAdapter {
  readonly provider: SyncProviderType;
  testConnection(): Promise<SyncConnectionTestResult>;
  pullSnapshot(): Promise<SyncSnapshot | null>;
  pushSnapshot(snapshot: SyncSnapshot): Promise<void>;
  sync(): Promise<SyncRunResult>;
}

/* ======================================
 * 自建轻量服务端增量同步协议（Node + Hono + SQLite）
 * ====================================== */

export interface SelfHostedEmailCodeRequest {
  email: string;
}

export interface SelfHostedEmailCodeResponse {
  ok: boolean;
  message: string;
  expiresInSeconds: number;
}

export interface SelfHostedVerifyEmailRequest {
  email: string;
  code: string;
  deviceId: string;
}

export interface SelfHostedVerifyEmailResponse {
  ok: boolean;
  syncKey: string;
  expiresAt?: ISODateTimeString;
  message?: string;
}

export interface SelfHostedSyncDeltaRequest {
  deviceId: string;
  sinceCursor: string | null;
  pages: DailyPage[];
  blocks: BrickBlock[];
  settings?: WorkspaceSettings;
}

export interface SelfHostedSyncDeltaResponse {
  ok: boolean;
  cursor: string;
  serverTime: ISODateTimeString;
  pages: DailyPage[];
  blocks: BrickBlock[];
  settings?: WorkspaceSettings;
  acceptedPages: number;
  acceptedBlocks: number;
}

export interface SelfHostedQuickKeyRequest {
  label?: string;
  deviceId?: string;
}

export interface SelfHostedQuickKeyResponse {
  ok: boolean;
  syncKey: string;
  message?: string;
}

export interface PublicSiteConfig {
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  announcement: string;
  analyticsHeadHtml: string;
  telegramUrl?: string;
  wechatGroupInfo?: string;
  wechatQrUrl?: string;
  qqGroupInfo?: string;
  updatedAt: ISODateTimeString;
}

export interface FeedbackSubmitRequest {
  name?: string;
  contact?: string;
  category?: 'bug' | 'feature' | 'general';
  content: string;
  pageUrl?: string;
}

export interface FeedbackSubmitResponse {
  ok: boolean;
  id?: string;
  message: string;
}
