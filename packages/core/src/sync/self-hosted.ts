import type { SelfHostedSyncConfig } from '../types/blocks.js';
import type {
  SelfHostedEmailCodeRequest,
  SelfHostedEmailCodeResponse,
  SelfHostedQuickKeyRequest,
  SelfHostedQuickKeyResponse,
  SelfHostedSyncDeltaRequest,
  SelfHostedSyncDeltaResponse,
  SelfHostedVerifyEmailRequest,
  SelfHostedVerifyEmailResponse,
  SyncAdapter,
  SyncConnectionTestResult,
  SyncRunResult,
  SyncSnapshot,
} from '../types/sync.js';
import {
  db,
  exportWorkspaceSnapshot,
  getOrCreateDeviceId,
  importWorkspaceSnapshot,
  saveWorkspaceSettings,
  type BrickDeskDatabase,
} from '../db/index.js';
import { mergeSnapshots } from './webdav.js';

function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('同步服务端地址不能为空');
  }
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

async function extractErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const json = (await response.clone().json()) as { message?: string };
    if (json && typeof json.message === 'string' && json.message.trim()) {
      return json.message.trim();
    }
  } catch {
    // 非 JSON 响应忽略
  }
  return `${fallback}（HTTP ${response.status}）`;
}

export interface SelfHostedSyncAdapterOptions {
  config: SelfHostedSyncConfig;
  dbInstance?: BrickDeskDatabase;
  fetchImpl?: typeof globalThis.fetch;
  persistCursor?: boolean;
}

/**
 * 预留的自建轻量服务端同步适配器（Node.js + Hono + SQLite / EdgeOne / 阿里云函数计算）
 * 鉴权方式：Sync Key + 邮箱验证码，无需第三方 OAuth 登录。
 */
export class SelfHostedSyncAdapter implements SyncAdapter {
  readonly provider = 'self-hosted' as const;
  private readonly config: SelfHostedSyncConfig;
  private readonly dbInstance: BrickDeskDatabase;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly persistCursor: boolean;

  constructor(options: SelfHostedSyncAdapterOptions) {
    this.config = options.config;
    this.dbInstance = options.dbInstance ?? db;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.persistCursor = options.persistCursor ?? true;
  }

  private getHeaders(includeAuth = true): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (includeAuth) {
      if (!this.config.syncKey.trim()) {
        throw new Error('请先填写 Sync Key（同步密钥）或通过邮箱验证码获取');
      }
      headers['X-Sync-Key'] = this.config.syncKey.trim();
    }
    return headers;
  }

  async issueQuickKey(label?: string): Promise<SelfHostedQuickKeyResponse> {
    const deviceId = await getOrCreateDeviceId(this.dbInstance);
    const payload: SelfHostedQuickKeyRequest = {
      label: label?.trim() || undefined,
      deviceId,
    };
    const response = await this.fetchImpl(
      `${normalizeBaseUrl(this.config.endpoint)}/v1/auth/quick-key`,
      {
        method: 'POST',
        headers: this.getHeaders(false),
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      throw new Error(await extractErrorMessage(response, '生成同步密钥失败'));
    }
    return (await response.json()) as SelfHostedQuickKeyResponse;
  }

  async requestEmailCode(email: string): Promise<SelfHostedEmailCodeResponse> {
    const payload: SelfHostedEmailCodeRequest = { email: email.trim() };
    const response = await this.fetchImpl(
      `${normalizeBaseUrl(this.config.endpoint)}/v1/auth/email-code`,
      {
        method: 'POST',
        headers: this.getHeaders(false),
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      throw new Error(await extractErrorMessage(response, '发送邮箱验证码失败'));
    }
    return (await response.json()) as SelfHostedEmailCodeResponse;
  }

  async verifyEmailCode(
    email: string,
    code: string,
  ): Promise<SelfHostedVerifyEmailResponse> {
    const deviceId = await getOrCreateDeviceId(this.dbInstance);
    const payload: SelfHostedVerifyEmailRequest = {
      email: email.trim(),
      code: code.trim(),
      deviceId,
    };
    const response = await this.fetchImpl(
      `${normalizeBaseUrl(this.config.endpoint)}/v1/auth/verify-email`,
      {
        method: 'POST',
        headers: this.getHeaders(false),
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      throw new Error(await extractErrorMessage(response, '验证邮箱失败'));
    }
    return (await response.json()) as SelfHostedVerifyEmailResponse;
  }

  async testConnection(): Promise<SyncConnectionTestResult> {
    const start = Date.now();
    try {
      const response = await this.fetchImpl(
        `${normalizeBaseUrl(this.config.endpoint)}/v1/health`,
        {
          method: 'GET',
          headers: this.getHeaders(Boolean(this.config.syncKey.trim())),
        },
      );
      const latencyMs = Date.now() - start;
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          message: 'Sync Key 无效或已过期，请重新验证邮箱获取',
        };
      }
      if (!response.ok) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          message: `服务端返回异常状态码：${response.status}`,
        };
      }
      return {
        ok: true,
        statusCode: response.status,
        latencyMs,
        message: `服务端连接正常（${latencyMs}ms）`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message:
          err instanceof Error ? `连接失败：${err.message}` : '连接失败',
      };
    }
  }

  async pullSnapshot(): Promise<SyncSnapshot | null> {
    const response = await this.fetchImpl(
      `${normalizeBaseUrl(this.config.endpoint)}/v1/sync/snapshot`,
      {
        method: 'GET',
        headers: this.getHeaders(true),
      },
    );
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`拉取自建服务端快照失败（HTTP ${response.status}）`);
    }
    return (await response.json()) as SyncSnapshot;
  }

  async pushSnapshot(snapshot: SyncSnapshot): Promise<void> {
    const response = await this.fetchImpl(
      `${normalizeBaseUrl(this.config.endpoint)}/v1/sync/snapshot`,
      {
        method: 'PUT',
        headers: this.getHeaders(true),
        body: JSON.stringify(snapshot),
      },
    );
    if (!response.ok) {
      throw new Error(`推送快照至自建服务端失败（HTTP ${response.status}）`);
    }
  }

  async sync(): Promise<SyncRunResult> {
    const syncedAt = new Date().toISOString();
    try {
      const localSnapshot = await exportWorkspaceSnapshot(this.dbInstance);
      const deltaReq: SelfHostedSyncDeltaRequest = {
        deviceId: localSnapshot.deviceId,
        sinceCursor: this.config.cursor,
        pages: localSnapshot.pages,
        blocks: localSnapshot.blocks,
        settings: localSnapshot.settings,
      };

      const response = await this.fetchImpl(
        `${normalizeBaseUrl(this.config.endpoint)}/v1/sync/delta`,
        {
          method: 'POST',
          headers: this.getHeaders(true),
          body: JSON.stringify(deltaReq),
        },
      );

      if (!response.ok) {
        throw new Error(await extractErrorMessage(response, '增量同步请求失败'));
      }

      const deltaRes = (await response.json()) as SelfHostedSyncDeltaResponse;
      const remoteSnapshot: SyncSnapshot = {
        schemaVersion: localSnapshot.schemaVersion,
        exportedAt: deltaRes.serverTime,
        deviceId: 'self-hosted-server',
        pages: deltaRes.pages,
        blocks: deltaRes.blocks,
        settings: deltaRes.settings,
      };

      const mergeResult = mergeSnapshots(localSnapshot, remoteSnapshot);
      const mergedToSave: SyncSnapshot = {
        ...mergeResult.merged,
        settings: mergeResult.merged.settings
          ? {
              ...mergeResult.merged.settings,
              selfHosted: {
                ...mergeResult.merged.settings.selfHosted,
                enabled: this.config.enabled,
                endpoint: this.config.endpoint,
                syncKey: this.config.syncKey,
                autoSyncIntervalMinutes: this.config.autoSyncIntervalMinutes,
                cursor: deltaRes.cursor,
                lastSyncAt: syncedAt,
              },
            }
          : undefined,
      };
      await importWorkspaceSnapshot(mergedToSave, 'replace', this.dbInstance);

      if (this.persistCursor) {
        await saveWorkspaceSettings(
          {
            selfHosted: {
              ...this.config,
              cursor: deltaRes.cursor,
              lastSyncAt: syncedAt,
            },
          },
          this.dbInstance,
        );
      }

      return {
        ok: true,
        provider: this.provider,
        syncedAt,
        pulled: true,
        pushed: true,
        stats: mergeResult.stats,
        message: '已完成云端增量同步',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '未知同步错误';
      return {
        ok: false,
        provider: this.provider,
        syncedAt,
        pulled: false,
        pushed: false,
        message: `自建同步失败：${message}`,
        error: message,
      };
    }
  }
}
