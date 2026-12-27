import type {
  DailyPage,
  BrickBlock,
  WebDAVConfig,
} from '../types/blocks.js';
import {
  SYNC_SCHEMA_VERSION,
  type EncryptedEnvelope,
  type SyncAdapter,
  type SyncConnectionTestResult,
  type SyncMergeResult,
  type SyncMergeStats,
  type SyncRunResult,
  type SyncSnapshot,
} from '../types/sync.js';
import {
  db,
  exportWorkspaceSnapshot,
  importWorkspaceSnapshot,
  saveWorkspaceSettings,
  type BrickDeskDatabase,
} from '../db/index.js';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

/* ============================
 * 二进制与 Base64 / ArrayBuffer 辅助工具
 * （确保符合 TypeScript 5.8 BufferSource 严格类型）
 * ============================ */

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }
    return globalThis.btoa(binary);
  }
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    const b2 = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
    output += BASE64_CHARS[b0 >> 2] ?? '';
    output += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)] ?? '';
    output +=
      i + 1 < bytes.length
        ? (BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] ?? '')
        : '=';
    output += i + 2 < bytes.length ? (BASE64_CHARS[b2 & 0x3f] ?? '') : '=';
  }
  return output;
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const clean = base64.replace(/[\s=]+/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i] ?? '');
    const c1 = BASE64_CHARS.indexOf(clean[i + 1] ?? '');
    const c2 = i + 2 < clean.length ? BASE64_CHARS.indexOf(clean[i + 2] ?? '') : -1;
    const c3 = i + 3 < clean.length ? BASE64_CHARS.indexOf(clean[i + 3] ?? '') : -1;
    if (c0 < 0 || c1 < 0) continue;
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) {
      out.push(((c1 & 0x0f) << 4) | (c2 >> 2));
      if (c3 >= 0) {
        out.push(((c2 & 0x03) << 6) | c3);
      }
    }
  }
  return new Uint8Array(out);
}

/**
 * UTF-8 安全的 Basic Auth 编码（兼容中文账号或应用密码）
 */
function encodeBasicAuth(username: string, password: string): string {
  const raw = `${username}:${password}`;
  const utf8Bytes = new TextEncoder().encode(raw);
  return `Basic ${bytesToBase64(utf8Bytes)}`;
}

/* ============================
 * Web Crypto API AES-GCM 端到端加密
 * ============================ */

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前运行环境不支持 Web Crypto API（需要 HTTPS 或 localhost）');
  }
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(passphrase)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<EncryptedEnvelope>;
  return (
    candidate.__brickdeskEncrypted === true &&
    candidate.version === 1 &&
    candidate.algorithm === 'AES-GCM' &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ciphertext === 'string'
  );
}

export async function encryptPayload(
  plaintext: string,
  passphrase: string,
): Promise<EncryptedEnvelope> {
  if (!passphrase.trim()) {
    throw new Error('已启用端到端加密，但未设置加密口令');
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('当前运行环境不支持 Web Crypto API');
  }

  const salt = new Uint8Array(SALT_BYTES);
  const iv = new Uint8Array(IV_BYTES);
  cryptoApi.getRandomValues(salt);
  cryptoApi.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded),
  );

  return {
    __brickdeskEncrypted: true,
    version: 1,
    algorithm: 'AES-GCM',
    kdf: 'PBKDF2',
    hash: 'SHA-256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    encryptedAt: new Date().toISOString(),
  };
}

export async function decryptPayload(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<string> {
  if (!passphrase.trim()) {
    throw new Error('远端快照已加密，请先填写正确的加密口令');
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('当前运行环境不支持 Web Crypto API');
  }

  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const key = await deriveAesKey(
    passphrase,
    salt,
    envelope.iterations || PBKDF2_ITERATIONS,
    ['decrypt'],
  );

  try {
    const plainBuffer = await cryptoApi.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('解密远端快照失败，请检查加密口令是否正确');
  }
}

/* ============================
 * 时间戳 Last-Write-Wins (LWW) 冲突合并引擎
 * ============================ */

function parseTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/**
 * 比较两份快照并执行字段级记录 LWW 合并：
 * - 页面按 updatedAt 取较新者，并依据合并后活跃区块重建 blockIds
 * - 区块按 updatedAt 取较新者（软删除 deletedAt 同样参与同步，防止已删区块复活）
 */
export function mergeSnapshots(
  local: SyncSnapshot,
  remote: SyncSnapshot,
): SyncMergeResult {
  const stats: SyncMergeStats = {
    pagesAdded: 0,
    pagesUpdated: 0,
    pagesUnchanged: 0,
    blocksAdded: 0,
    blocksUpdated: 0,
    blocksUnchanged: 0,
    conflictsResolvedByRemote: 0,
    conflictsResolvedByLocal: 0,
  };

  // 合并区块
  const blockMap = new Map<string, BrickBlock>();
  for (const block of local.blocks) {
    blockMap.set(block.id, block);
  }

  for (const remoteBlock of remote.blocks) {
    const localBlock = blockMap.get(remoteBlock.id);
    if (!localBlock) {
      blockMap.set(remoteBlock.id, remoteBlock);
      stats.blocksAdded += 1;
      continue;
    }

    const localTime = Math.max(
      parseTimestamp(localBlock.updatedAt),
      parseTimestamp(localBlock.deletedAt),
    );
    const remoteTime = Math.max(
      parseTimestamp(remoteBlock.updatedAt),
      parseTimestamp(remoteBlock.deletedAt),
    );

    if (remoteTime > localTime) {
      blockMap.set(remoteBlock.id, remoteBlock);
      stats.blocksUpdated += 1;
      stats.conflictsResolvedByRemote += 1;
    } else if (localTime > remoteTime) {
      stats.conflictsResolvedByLocal += 1;
    } else {
      stats.blocksUnchanged += 1;
    }
  }

  const mergedBlocks = Array.from(blockMap.values());

  // 合并页面
  const pageMap = new Map<string, DailyPage>();
  for (const page of local.pages) {
    pageMap.set(page.date, page);
  }

  for (const remotePage of remote.pages) {
    const localPage = pageMap.get(remotePage.date);
    if (!localPage) {
      pageMap.set(remotePage.date, remotePage);
      stats.pagesAdded += 1;
      continue;
    }

    const localTime = parseTimestamp(localPage.updatedAt);
    const remoteTime = parseTimestamp(remotePage.updatedAt);
    if (remoteTime > localTime) {
      pageMap.set(remotePage.date, remotePage);
      stats.pagesUpdated += 1;
      stats.conflictsResolvedByRemote += 1;
    } else if (localTime > remoteTime) {
      stats.conflictsResolvedByLocal += 1;
    } else {
      stats.pagesUnchanged += 1;
    }
  }

  // 依据合并后的活跃区块重建每个页面的 blockIds，避免排序与删除不一致
  const activeByDate = new Map<string, BrickBlock[]>();
  for (const block of mergedBlocks) {
    if (block.deletedAt) continue;
    const list = activeByDate.get(block.pageDate) ?? [];
    list.push(block);
    activeByDate.set(block.pageDate, list);
  }

  const mergedPages: DailyPage[] = Array.from(pageMap.values()).map((page) => {
    const activeBlocks = (activeByDate.get(page.date) ?? []).sort(
      (a, b) => a.order - b.order,
    );
    return {
      ...page,
      blockIds: activeBlocks.map((b) => b.id),
    };
  });

  // 合并设置（取较新时间戳，但避免覆盖当前设备敏感本地开关时丢失字段）
  let mergedSettings = local.settings;
  if (remote.settings && !local.settings) {
    mergedSettings = remote.settings;
  } else if (remote.settings && local.settings) {
    const localSettingsTime = parseTimestamp(local.settings.updatedAt);
    const remoteSettingsTime = parseTimestamp(remote.settings.updatedAt);
    if (remoteSettingsTime > localSettingsTime) {
      mergedSettings = {
        ...local.settings,
        ...remote.settings,
        webdav: {
          ...local.settings.webdav,
          ...remote.settings.webdav,
          endpoint: local.settings.webdav.endpoint || remote.settings.webdav.endpoint,
          lastSyncAt: local.settings.webdav.lastSyncAt ?? remote.settings.webdav.lastSyncAt,
        },
        selfHosted: {
          ...local.settings.selfHosted,
          ...remote.settings.selfHosted,
          endpoint:
            local.settings.selfHosted.endpoint || remote.settings.selfHosted.endpoint,
          syncKey:
            local.settings.selfHosted.syncKey || remote.settings.selfHosted.syncKey,
          cursor: local.settings.selfHosted.cursor ?? remote.settings.selfHosted.cursor,
          lastSyncAt:
            local.settings.selfHosted.lastSyncAt ?? remote.settings.selfHosted.lastSyncAt,
        },
        aiCopilot: {
          ...local.settings.aiCopilot,
          ...remote.settings.aiCopilot,
        },
      };
    }
  }

  return {
    merged: {
      schemaVersion: Math.max(
        SYNC_SCHEMA_VERSION,
        local.schemaVersion,
        remote.schemaVersion,
      ),
      exportedAt: new Date().toISOString(),
      deviceId: local.deviceId,
      pages: mergedPages,
      blocks: mergedBlocks,
      settings: mergedSettings,
    },
    stats,
  };
}

/* ============================
 * 坚果云等标准 WebDAV 同步适配器
 * ============================ */

function normalizeEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new Error('WebDAV 地址不能为空');
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function normalizeRelativeSegment(segment: string): string {
  return segment
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '.' && part !== '..')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export interface WebDAVSyncAdapterOptions {
  config: WebDAVConfig;
  dbInstance?: BrickDeskDatabase;
  fetchImpl?: typeof globalThis.fetch;
  persistLastSync?: boolean;
}

export class WebDAVSyncAdapter implements SyncAdapter {
  readonly provider = 'webdav' as const;
  private readonly config: WebDAVConfig;
  private readonly dbInstance: BrickDeskDatabase;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly persistLastSync: boolean;

  constructor(options: WebDAVSyncAdapterOptions) {
    this.config = options.config;
    this.dbInstance = options.dbInstance ?? db;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.persistLastSync = options.persistLastSync ?? true;
  }

  private getAuthHeader(): string {
    if (!this.config.username.trim() || !this.config.password) {
      throw new Error('请填写 WebDAV 账号与密码（坚果云需使用应用专用密码）');
    }
    return encodeBasicAuth(this.config.username.trim(), this.config.password);
  }

  private getDirUrl(): string {
    const base = normalizeEndpoint(this.config.endpoint);
    const dir = normalizeRelativeSegment(this.config.remoteDir || 'BrickDesk');
    return dir ? `${base}${dir}/` : base;
  }

  private getFileUrl(): string {
    const dirUrl = this.getDirUrl();
    const filename =
      normalizeRelativeSegment(this.config.filename || 'brickdesk-snapshot.json') ||
      'brickdesk-snapshot.json';
    return `${dirUrl}${filename}`;
  }

  /**
   * 校验 WebDAV 连通性与鉴权
   */
  async testConnection(): Promise<SyncConnectionTestResult> {
    const start = Date.now();
    try {
      const response = await this.fetchImpl(normalizeEndpoint(this.config.endpoint), {
        method: 'PROPFIND',
        headers: {
          Authorization: this.getAuthHeader(),
          Depth: '0',
        },
      });
      const latencyMs = Date.now() - start;

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          message: '鉴权失败，请检查账号或坚果云应用专用密码是否正确',
        };
      }

      if (response.ok || response.status === 207) {
        return {
          ok: true,
          statusCode: response.status,
          latencyMs,
          message: `连接成功（${latencyMs}ms）`,
        };
      }

      return {
        ok: false,
        statusCode: response.status,
        latencyMs,
        message: `WebDAV 服务返回异常状态码：${response.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message:
          err instanceof Error
            ? `连接失败：${err.message}`
            : '连接失败，请检查网络或跨域配置',
      };
    }
  }

  /**
   * 确保云端同步目录存在（逐级执行 MKCOL，忽略 405 已存在状态）
   */
  async ensureRemoteDirectory(): Promise<void> {
    const base = normalizeEndpoint(this.config.endpoint);
    const segments = (this.config.remoteDir || 'BrickDesk')
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== '.' && s !== '..');

    let currentUrl = base;
    for (const seg of segments) {
      currentUrl = `${currentUrl}${encodeURIComponent(seg)}/`;
      const response = await this.fetchImpl(currentUrl, {
        method: 'MKCOL',
        headers: {
          Authorization: this.getAuthHeader(),
        },
      });
      // 201 创建成功，405/301/409 目录通常已存在
      if (
        !response.ok &&
        response.status !== 405 &&
        response.status !== 301 &&
        response.status !== 409
      ) {
        throw new Error(`创建 WebDAV 目录失败（HTTP ${response.status}）：${currentUrl}`);
      }
    }
  }

  /**
   * 从远端拉取快照；若文件不存在（404）返回 null
   */
  async pullSnapshot(): Promise<SyncSnapshot | null> {
    const response = await this.fetchImpl(this.getFileUrl(), {
      method: 'GET',
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: 'application/json',
      },
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`拉取远端快照失败（HTTP ${response.status}）`);
    }

    const rawText = await response.text();
    if (!rawText.trim()) {
      return null;
    }

    const parsed: unknown = JSON.parse(rawText);
    let snapshot: SyncSnapshot;

    if (isEncryptedEnvelope(parsed)) {
      const decrypted = await decryptPayload(
        parsed,
        this.config.encryptionPassphrase,
      );
      snapshot = JSON.parse(decrypted) as SyncSnapshot;
    } else {
      snapshot = parsed as SyncSnapshot;
    }

    if (
      !snapshot ||
      !Array.isArray(snapshot.pages) ||
      !Array.isArray(snapshot.blocks)
    ) {
      throw new Error('远端快照格式无效，已中止合并以保护本地数据');
    }

    return snapshot;
  }

  /**
   * 将本地快照上传至远端 WebDAV（按配置自动进行 AES-GCM 加密）
   */
  async pushSnapshot(snapshot: SyncSnapshot): Promise<void> {
    await this.ensureRemoteDirectory();

    const jsonText = JSON.stringify(snapshot);
    const body = this.config.encryptSnapshot
      ? JSON.stringify(
          await encryptPayload(jsonText, this.config.encryptionPassphrase),
        )
      : jsonText;

    const response = await this.fetchImpl(this.getFileUrl(), {
      method: 'PUT',
      headers: {
        Authorization: this.getAuthHeader(),
        'Content-Type': 'application/json; charset=utf-8',
      },
      body,
    });

    if (!response.ok && response.status !== 201 && response.status !== 204) {
      throw new Error(`上传快照至 WebDAV 失败（HTTP ${response.status}）`);
    }
  }

  /**
   * 执行完整同步周期：拉取 -> LWW 合并 -> 写回本地 -> 上传远端
   */
  async sync(): Promise<SyncRunResult> {
    const syncedAt = new Date().toISOString();
    try {
      const localSnapshot = await exportWorkspaceSnapshot(this.dbInstance);
      const remoteSnapshot = await this.pullSnapshot();

      let finalSnapshot: SyncSnapshot = localSnapshot;
      let stats: SyncMergeStats | undefined;

      if (remoteSnapshot) {
        const mergeResult = mergeSnapshots(localSnapshot, remoteSnapshot);
        finalSnapshot = mergeResult.merged;
        stats = mergeResult.stats;
        await importWorkspaceSnapshot(finalSnapshot, 'replace', this.dbInstance);
      }

      await this.pushSnapshot(finalSnapshot);

      if (this.persistLastSync) {
        await saveWorkspaceSettings(
          {
            webdav: {
              ...this.config,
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
        pulled: remoteSnapshot !== null,
        pushed: true,
        stats,
        message: remoteSnapshot
          ? '已完成双向同步并合并最新变更'
          : '首次同步完成，已上传本地快照',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '未知同步错误';
      return {
        ok: false,
        provider: this.provider,
        syncedAt,
        pulled: false,
        pushed: false,
        message: `WebDAV 同步失败：${message}`,
        error: message,
      };
    }
  }
}

/* ============================
 * 定时同步调度器（带并发防重入锁）
 * ============================ */

export class SyncScheduler {
  private timerId: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;
  private readonly adapterFactory: () => SyncAdapter | null;
  private readonly onResult?: (result: SyncRunResult) => void;

  constructor(
    adapterFactory: () => SyncAdapter | null,
    onResult?: (result: SyncRunResult) => void,
  ) {
    this.adapterFactory = adapterFactory;
    this.onResult = onResult;
  }

  start(intervalMinutes: number): void {
    this.stop();
    if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
      return;
    }
    const intervalMs = Math.max(60_000, Math.round(intervalMinutes * 60_000));
    this.timerId = setInterval(() => {
      void this.triggerNow();
    }, intervalMs);
  }

  stop(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  async triggerNow(): Promise<SyncRunResult | null> {
    if (this.isRunning) {
      return null;
    }
    const adapter = this.adapterFactory();
    if (!adapter) {
      return null;
    }
    this.isRunning = true;
    try {
      const result = await adapter.sync();
      this.onResult?.(result);
      return result;
    } finally {
      this.isRunning = false;
    }
  }
}

export { SyncScheduler as WebDAVSyncScheduler };
