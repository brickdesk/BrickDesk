import type {
  BrickBlock,
  DailyPage,
  SelfHostedSyncDeltaRequest,
  SelfHostedSyncDeltaResponse,
  SyncSnapshot,
  WorkspaceSettings,
} from '@brickdesk/core';
import { generateId, generateSyncKey } from '../utils/crypto.js';
import {
  DEFAULT_RUNTIME_INTEGRATIONS,
  DEFAULT_SITE_CONFIG,
  SYNC_SCHEMA_VERSION,
  parseTimestamp,
  type AccountSummary,
  type AdminStats,
  type CreateFeedbackInput,
  type FeedbackCategory,
  type FeedbackRecord,
  type FeedbackStatus,
  type ISyncStore,
  type RuntimeIntegrationsConfig,
  type SiteConfigData,
  type UpdateFeedbackInput,
} from './types.js';

const MAX_CODE_ATTEMPTS = 5;

export interface D1ResultLike<T = unknown> {
  results?: T[];
  success?: boolean;
  meta?: {
    changes?: number;
  };
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<D1ResultLike<T>>;
  run(): Promise<D1ResultLike>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(
    statements: D1PreparedStatementLike[],
  ): Promise<D1ResultLike<T>[]>;
}

interface EmailCodeRow {
  email: string;
  code: string;
  expires_at: number;
  attempts: number;
}

interface FeedbackRow {
  id: string;
  name: string | null;
  contact: string | null;
  category: string;
  content: string;
  page_url: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}

function mapFeedbackRow(row: FeedbackRow): FeedbackRecord {
  const category: FeedbackCategory =
    row.category === 'bug' || row.category === 'feature'
      ? row.category
      : 'general';
  const status: FeedbackStatus =
    row.status === 'read' || row.status === 'resolved' ? row.status : 'new';
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    category,
    content: row.content,
    pageUrl: row.page_url,
    status,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * 基于 Cloudflare D1 的边缘存储驱动（纯 Web Standard，无 Node.js 依赖）
 */
export class D1SyncStore implements ISyncStore {
  readonly driver = 'd1' as const;
  private readonly db: D1DatabaseLike;

  constructor(db: D1DatabaseLike) {
    this.db = db;
  }

  async createOrUpdateEmailCode(
    email: string,
    code: string,
    ttlSeconds = 300,
  ): Promise<void> {
    const normalized = email.trim().toLowerCase();
    const expiresAt = Date.now() + ttlSeconds * 1000;
    await this.db
      .prepare(
        `INSERT INTO email_codes (email, code, expires_at, attempts)
         VALUES (?, ?, ?, 0)
         ON CONFLICT(email) DO UPDATE SET
           code = excluded.code,
           expires_at = excluded.expires_at,
           attempts = 0`,
      )
      .bind(normalized, code, expiresAt)
      .run();
  }

  async verifyEmailCodeAndIssueSyncKey(
    email: string,
    code: string,
  ): Promise<{ ok: true; syncKey: string } | { ok: false; message: string }> {
    const normalized = email.trim().toLowerCase();
    const row = await this.db
      .prepare(
        'SELECT email, code, expires_at, attempts FROM email_codes WHERE email = ?',
      )
      .bind(normalized)
      .first<EmailCodeRow>();

    if (!row) {
      return { ok: false, message: '请先获取邮箱验证码' };
    }
    if (Date.now() > row.expires_at) {
      await this.db
        .prepare('DELETE FROM email_codes WHERE email = ?')
        .bind(normalized)
        .run();
      return { ok: false, message: '验证码已过期，请重新发送' };
    }
    if (row.attempts >= MAX_CODE_ATTEMPTS) {
      await this.db
        .prepare('DELETE FROM email_codes WHERE email = ?')
        .bind(normalized)
        .run();
      return { ok: false, message: '尝试次数过多，请重新获取验证码' };
    }
    if (row.code !== code.trim()) {
      await this.db
        .prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?')
        .bind(normalized)
        .run();
      return { ok: false, message: '验证码不正确' };
    }

    await this.db
      .prepare('DELETE FROM email_codes WHERE email = ?')
      .bind(normalized)
      .run();

    const existing = await this.db
      .prepare('SELECT sync_key FROM accounts WHERE email = ?')
      .bind(normalized)
      .first<{ sync_key: string }>();

    if (existing) {
      return { ok: true, syncKey: existing.sync_key };
    }

    const syncKey = generateSyncKey();
    await this.db
      .prepare(
        'INSERT INTO accounts (sync_key, email, label, created_at) VALUES (?, ?, NULL, ?)',
      )
      .bind(syncKey, normalized, new Date().toISOString())
      .run();

    return { ok: true, syncKey };
  }

  async createQuickAccount(
    label?: string,
  ): Promise<{ syncKey: string; createdAt: string }> {
    const syncKey = generateSyncKey();
    const createdAt = new Date().toISOString();
    const cleanLabel = label?.trim().slice(0, 80) || null;
    await this.db
      .prepare(
        'INSERT INTO accounts (sync_key, email, label, created_at) VALUES (?, NULL, ?, ?)',
      )
      .bind(syncKey, cleanLabel, createdAt)
      .run();
    return { syncKey, createdAt };
  }

  async validateSyncKey(syncKey: string): Promise<boolean> {
    if (!syncKey.trim()) return false;
    const row = await this.db
      .prepare('SELECT sync_key FROM accounts WHERE sync_key = ?')
      .bind(syncKey.trim())
      .first<{ sync_key: string }>();
    return Boolean(row);
  }

  async applyDelta(
    syncKey: string,
    req: SelfHostedSyncDeltaRequest,
  ): Promise<SelfHostedSyncDeltaResponse> {
    const sinceSeq = req.sinceCursor ? Number(req.sinceCursor) || 0 : 0;
    const nowIso = new Date().toISOString();

    // 1. 批量读取当前序号及已有记录元数据
    const [seqRes, existingPagesRes, existingBlocksRes, existingSettingsRes] =
      await Promise.all([
        this.db
          .prepare('SELECT seq FROM sequences WHERE sync_key = ?')
          .bind(syncKey)
          .first<{ seq: number }>(),
        this.db
          .prepare('SELECT date, updated_at FROM pages WHERE sync_key = ?')
          .bind(syncKey)
          .all<{ date: string; updated_at: string }>(),
        this.db
          .prepare(
            'SELECT id, updated_at, deleted_at FROM blocks WHERE sync_key = ?',
          )
          .bind(syncKey)
          .all<{ id: string; updated_at: string; deleted_at: string | null }>(),
        this.db
          .prepare('SELECT updated_at FROM settings WHERE sync_key = ?')
          .bind(syncKey)
          .first<{ updated_at: string }>(),
      ]);

    let nextSeq = seqRes?.seq ?? 0;
    const pageTimeMap = new Map<string, number>();
    for (const r of existingPagesRes.results ?? []) {
      pageTimeMap.set(r.date, parseTimestamp(r.updated_at));
    }
    const blockTimeMap = new Map<string, number>();
    for (const r of existingBlocksRes.results ?? []) {
      blockTimeMap.set(
        r.id,
        Math.max(parseTimestamp(r.updated_at), parseTimestamp(r.deleted_at)),
      );
    }

    const statements: D1PreparedStatementLike[] = [];
    let acceptedPages = 0;
    let acceptedBlocks = 0;

    for (const page of req.pages) {
      const incomingTime = parseTimestamp(page.updatedAt);
      const existingTime = pageTimeMap.get(page.date);
      if (existingTime === undefined || incomingTime > existingTime) {
        nextSeq += 1;
        pageTimeMap.set(page.date, incomingTime);
        statements.push(
          this.db
            .prepare(
              `INSERT INTO pages (sync_key, date, payload, updated_at, server_seq)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(sync_key, date) DO UPDATE SET
                 payload = excluded.payload,
                 updated_at = excluded.updated_at,
                 server_seq = excluded.server_seq`,
            )
            .bind(syncKey, page.date, JSON.stringify(page), page.updatedAt, nextSeq),
        );
        acceptedPages += 1;
      }
    }

    for (const block of req.blocks) {
      const incomingTime = Math.max(
        parseTimestamp(block.updatedAt),
        parseTimestamp(block.deletedAt),
      );
      const existingTime = blockTimeMap.get(block.id);
      if (existingTime === undefined || incomingTime > existingTime) {
        nextSeq += 1;
        blockTimeMap.set(block.id, incomingTime);
        statements.push(
          this.db
            .prepare(
              `INSERT INTO blocks (sync_key, id, payload, updated_at, deleted_at, server_seq)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(sync_key, id) DO UPDATE SET
                 payload = excluded.payload,
                 updated_at = excluded.updated_at,
                 deleted_at = excluded.deleted_at,
                 server_seq = excluded.server_seq`,
            )
            .bind(
              syncKey,
              block.id,
              JSON.stringify(block),
              block.updatedAt,
              block.deletedAt ?? null,
              nextSeq,
            ),
        );
        acceptedBlocks += 1;
      }
    }

    if (req.settings) {
      const incomingTime = parseTimestamp(req.settings.updatedAt);
      const existingTime = existingSettingsRes
        ? parseTimestamp(existingSettingsRes.updated_at)
        : -1;
      if (!existingSettingsRes || incomingTime > existingTime) {
        nextSeq += 1;
        statements.push(
          this.db
            .prepare(
              `INSERT INTO settings (sync_key, payload, updated_at, server_seq)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(sync_key) DO UPDATE SET
                 payload = excluded.payload,
                 updated_at = excluded.updated_at,
                 server_seq = excluded.server_seq`,
            )
            .bind(
              syncKey,
              JSON.stringify(req.settings),
              req.settings.updatedAt,
              nextSeq,
            ),
        );
      }
    }

    if (statements.length > 0) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO sequences (sync_key, seq) VALUES (?, ?)
             ON CONFLICT(sync_key) DO UPDATE SET seq = excluded.seq`,
          )
          .bind(syncKey, nextSeq),
      );
    }

    statements.push(
      this.db
        .prepare('UPDATE accounts SET last_sync_at = ? WHERE sync_key = ?')
        .bind(nowIso, syncKey),
    );

    await this.db.batch(statements);

    // 2. 返回游标之后的全部远端变更
    const [pageRowsRes, blockRowsRes, settingsRow] = await Promise.all([
      this.db
        .prepare(
          'SELECT payload FROM pages WHERE sync_key = ? AND server_seq > ? ORDER BY server_seq ASC',
        )
        .bind(syncKey, sinceSeq)
        .all<{ payload: string }>(),
      this.db
        .prepare(
          'SELECT payload FROM blocks WHERE sync_key = ? AND server_seq > ? ORDER BY server_seq ASC',
        )
        .bind(syncKey, sinceSeq)
        .all<{ payload: string }>(),
      this.db
        .prepare(
          'SELECT payload FROM settings WHERE sync_key = ? AND server_seq > ?',
        )
        .bind(syncKey, sinceSeq)
        .first<{ payload: string }>(),
    ]);

    return {
      ok: true,
      cursor: String(nextSeq),
      serverTime: nowIso,
      pages: (pageRowsRes.results ?? []).map(
        (r) => JSON.parse(r.payload) as DailyPage,
      ),
      blocks: (blockRowsRes.results ?? []).map(
        (r) => JSON.parse(r.payload) as BrickBlock,
      ),
      settings: settingsRow
        ? (JSON.parse(settingsRow.payload) as WorkspaceSettings)
        : undefined,
      acceptedPages,
      acceptedBlocks,
    };
  }

  async getFullSnapshot(syncKey: string): Promise<SyncSnapshot | null> {
    const [pagesRes, blocksRes, settingsRow] = await Promise.all([
      this.db
        .prepare('SELECT payload FROM pages WHERE sync_key = ?')
        .bind(syncKey)
        .all<{ payload: string }>(),
      this.db
        .prepare('SELECT payload FROM blocks WHERE sync_key = ?')
        .bind(syncKey)
        .all<{ payload: string }>(),
      this.db
        .prepare('SELECT payload FROM settings WHERE sync_key = ?')
        .bind(syncKey)
        .first<{ payload: string }>(),
    ]);

    const pages = pagesRes.results ?? [];
    const blocks = blocksRes.results ?? [];
    if (pages.length === 0 && blocks.length === 0 && !settingsRow) {
      return null;
    }

    return {
      schemaVersion: SYNC_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      deviceId: 'brickdesk-server',
      pages: pages.map((r) => JSON.parse(r.payload) as DailyPage),
      blocks: blocks.map((r) => JSON.parse(r.payload) as BrickBlock),
      settings: settingsRow
        ? (JSON.parse(settingsRow.payload) as WorkspaceSettings)
        : undefined,
    };
  }

  async replaceFullSnapshot(
    syncKey: string,
    snapshot: SyncSnapshot,
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const seqRow = await this.db
      .prepare('SELECT seq FROM sequences WHERE sync_key = ?')
      .bind(syncKey)
      .first<{ seq: number }>();
    let seq = seqRow?.seq ?? 0;

    const statements: D1PreparedStatementLike[] = [
      this.db.prepare('DELETE FROM pages WHERE sync_key = ?').bind(syncKey),
      this.db.prepare('DELETE FROM blocks WHERE sync_key = ?').bind(syncKey),
    ];

    for (const page of snapshot.pages) {
      seq += 1;
      statements.push(
        this.db
          .prepare(
            'INSERT INTO pages (sync_key, date, payload, updated_at, server_seq) VALUES (?, ?, ?, ?, ?)',
          )
          .bind(syncKey, page.date, JSON.stringify(page), page.updatedAt, seq),
      );
    }

    for (const block of snapshot.blocks) {
      seq += 1;
      statements.push(
        this.db
          .prepare(
            'INSERT INTO blocks (sync_key, id, payload, updated_at, deleted_at, server_seq) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(
            syncKey,
            block.id,
            JSON.stringify(block),
            block.updatedAt,
            block.deletedAt ?? null,
            seq,
          ),
      );
    }

    if (snapshot.settings) {
      seq += 1;
      statements.push(
        this.db
          .prepare(
            `INSERT INTO settings (sync_key, payload, updated_at, server_seq)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(sync_key) DO UPDATE SET
               payload = excluded.payload,
               updated_at = excluded.updated_at,
               server_seq = excluded.server_seq`,
          )
          .bind(
            syncKey,
            JSON.stringify(snapshot.settings),
            snapshot.settings.updatedAt,
            seq,
          ),
      );
    }

    statements.push(
      this.db
        .prepare(
          `INSERT INTO sequences (sync_key, seq) VALUES (?, ?)
           ON CONFLICT(sync_key) DO UPDATE SET seq = excluded.seq`,
        )
        .bind(syncKey, seq),
      this.db
        .prepare('UPDATE accounts SET last_sync_at = ? WHERE sync_key = ?')
        .bind(nowIso, syncKey),
    );

    await this.db.batch(statements);
  }

  async getAdminStats(): Promise<AdminStats> {
    const [a, p, b, ft, fn] = await Promise.all([
      this.db.prepare('SELECT COUNT(*) AS c FROM accounts').first<{ c: number }>(),
      this.db.prepare('SELECT COUNT(*) AS c FROM pages').first<{ c: number }>(),
      this.db
        .prepare('SELECT COUNT(*) AS c FROM blocks WHERE deleted_at IS NULL')
        .first<{ c: number }>(),
      this.db
        .prepare('SELECT COUNT(*) AS c FROM feedback_messages')
        .first<{ c: number }>(),
      this.db
        .prepare(
          "SELECT COUNT(*) AS c FROM feedback_messages WHERE status = 'new'",
        )
        .first<{ c: number }>(),
    ]);
    return {
      accountCount: a?.c ?? 0,
      pageCount: p?.c ?? 0,
      blockCount: b?.c ?? 0,
      feedbackTotal: ft?.c ?? 0,
      feedbackNew: fn?.c ?? 0,
    };
  }

  async listAccounts(): Promise<AccountSummary[]> {
    const res = await this.db
      .prepare(
        `SELECT a.sync_key, a.email, a.label, a.created_at, a.last_sync_at,
                (SELECT COUNT(*) FROM pages p WHERE p.sync_key = a.sync_key) AS page_count,
                (SELECT COUNT(*) FROM blocks b WHERE b.sync_key = a.sync_key AND b.deleted_at IS NULL) AS block_count
         FROM accounts a
         ORDER BY a.created_at DESC
         LIMIT 200`,
      )
      .all<{
        sync_key: string;
        email: string | null;
        label: string | null;
        created_at: string;
        last_sync_at: string | null;
        page_count: number;
        block_count: number;
      }>();

    return (res.results ?? []).map((r) => ({
      syncKey: r.sync_key,
      email: r.email,
      label: r.label,
      createdAt: r.created_at,
      lastSyncAt: r.last_sync_at,
      pageCount: r.page_count,
      blockCount: r.block_count,
    }));
  }

  async revokeAccount(syncKey: string): Promise<boolean> {
    const key = syncKey.trim();
    if (!key) return false;
    const results = await this.db.batch([
      this.db.prepare('DELETE FROM pages WHERE sync_key = ?').bind(key),
      this.db.prepare('DELETE FROM blocks WHERE sync_key = ?').bind(key),
      this.db.prepare('DELETE FROM settings WHERE sync_key = ?').bind(key),
      this.db.prepare('DELETE FROM sequences WHERE sync_key = ?').bind(key),
      this.db.prepare('DELETE FROM accounts WHERE sync_key = ?').bind(key),
    ]);
    const accountDel = results[4];
    return (accountDel?.meta?.changes ?? 0) > 0;
  }

  async getSiteConfig(): Promise<SiteConfigData> {
    const row = await this.db
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ?')
      .bind('public')
      .first<{ value: string; updated_at: string }>();
    if (!row) return { ...DEFAULT_SITE_CONFIG };
    try {
      const parsed = JSON.parse(row.value) as Partial<SiteConfigData>;
      return {
        ...DEFAULT_SITE_CONFIG,
        ...parsed,
        updatedAt: row.updated_at,
      };
    } catch {
      return { ...DEFAULT_SITE_CONFIG };
    }
  }

  async saveSiteConfig(patch: Partial<SiteConfigData>): Promise<SiteConfigData> {
    const current = await this.getSiteConfig();
    const updatedAt = new Date().toISOString();
    const next: SiteConfigData = {
      seoTitle: (patch.seoTitle ?? current.seoTitle).trim().slice(0, 120),
      seoDescription: (patch.seoDescription ?? current.seoDescription)
        .trim()
        .slice(0, 400),
      seoKeywords: (patch.seoKeywords ?? current.seoKeywords)
        .trim()
        .slice(0, 300),
      announcement: (patch.announcement ?? current.announcement)
        .trim()
        .slice(0, 500),
      analyticsHeadHtml: (
        patch.analyticsHeadHtml ?? current.analyticsHeadHtml
      )
        .trim()
        .slice(0, 8000),
      telegramUrl: (patch.telegramUrl ?? current.telegramUrl)
        .trim()
        .slice(0, 300),
      wechatGroupInfo: (patch.wechatGroupInfo ?? current.wechatGroupInfo)
        .trim()
        .slice(0, 300),
      wechatQrUrl: (patch.wechatQrUrl ?? current.wechatQrUrl)
        .trim()
        .slice(0, 500),
      qqGroupInfo: (patch.qqGroupInfo ?? current.qqGroupInfo)
        .trim()
        .slice(0, 300),
      updatedAt,
    };
    await this.db
      .prepare(
        `INSERT INTO site_config (key, value, updated_at)
         VALUES ('public', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .bind(JSON.stringify(next), updatedAt)
      .run();
    return next;
  }

  async getRuntimeIntegrations(): Promise<RuntimeIntegrationsConfig> {
    const row = await this.db
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ?')
      .bind('runtime_secrets')
      .first<{ value: string; updated_at: string }>();
    if (!row) return { ...DEFAULT_RUNTIME_INTEGRATIONS };
    try {
      const parsed = JSON.parse(row.value) as Partial<RuntimeIntegrationsConfig>;
      return {
        ...DEFAULT_RUNTIME_INTEGRATIONS,
        ...parsed,
        updatedAt: row.updated_at,
      };
    } catch {
      return { ...DEFAULT_RUNTIME_INTEGRATIONS };
    }
  }

  async saveRuntimeIntegrations(
    patch: Partial<RuntimeIntegrationsConfig>,
  ): Promise<RuntimeIntegrationsConfig> {
    const current = await this.getRuntimeIntegrations();
    const updatedAt = new Date().toISOString();
    const pick = (nextVal: string | undefined, prevVal: string, maxLen = 500) =>
      nextVal === undefined ? prevVal : nextVal.trim().slice(0, maxLen);
    const next: RuntimeIntegrationsConfig = {
      resendApiKey: pick(patch.resendApiKey, current.resendApiKey, 300),
      mailFrom: pick(patch.mailFrom, current.mailFrom, 200),
      adminNotifyEmail: pick(patch.adminNotifyEmail, current.adminNotifyEmail, 200),
      mailWebhookUrl: pick(patch.mailWebhookUrl, current.mailWebhookUrl, 500),
      mailWebhookToken: pick(patch.mailWebhookToken, current.mailWebhookToken, 300),
      notifyWebhookUrl: pick(patch.notifyWebhookUrl, current.notifyWebhookUrl, 500),
      adminAiBaseUrl: pick(patch.adminAiBaseUrl, current.adminAiBaseUrl, 300),
      adminAiApiKey: pick(patch.adminAiApiKey, current.adminAiApiKey, 300),
      adminAiModel: pick(patch.adminAiModel, current.adminAiModel, 120),
      updatedAt,
    };
    await this.db
      .prepare(
        `INSERT INTO site_config (key, value, updated_at)
         VALUES ('runtime_secrets', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .bind(JSON.stringify(next), updatedAt)
      .run();
    return next;
  }

  async createFeedback(input: CreateFeedbackInput): Promise<FeedbackRecord> {
    const id = generateId();
    const nowIso = new Date().toISOString();
    const category: FeedbackCategory =
      input.category === 'bug' || input.category === 'feature'
        ? input.category
        : 'general';
    const record: FeedbackRecord = {
      id,
      name: input.name?.trim().slice(0, 80) || null,
      contact: input.contact?.trim().slice(0, 120) || null,
      category,
      content: input.content.trim().slice(0, 4000),
      pageUrl: input.pageUrl?.trim().slice(0, 300) || null,
      status: 'new',
      adminNote: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.db
      .prepare(
        `INSERT INTO feedback_messages
          (id, name, contact, category, content, page_url, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        record.name,
        record.contact,
        record.category,
        record.content,
        record.pageUrl,
        record.status,
        record.adminNote,
        record.createdAt,
        record.updatedAt,
      )
      .run();
    return record;
  }

  async listFeedback(status?: FeedbackStatus): Promise<FeedbackRecord[]> {
    const res = status
      ? await this.db
          .prepare(
            'SELECT * FROM feedback_messages WHERE status = ? ORDER BY created_at DESC LIMIT 200',
          )
          .bind(status)
          .all<FeedbackRow>()
      : await this.db
          .prepare(
            'SELECT * FROM feedback_messages ORDER BY created_at DESC LIMIT 200',
          )
          .all<FeedbackRow>();
    return (res.results ?? []).map(mapFeedbackRow);
  }

  async updateFeedback(
    id: string,
    patch: UpdateFeedbackInput,
  ): Promise<FeedbackRecord | null> {
    const existing = await this.db
      .prepare('SELECT * FROM feedback_messages WHERE id = ?')
      .bind(id)
      .first<FeedbackRow>();
    if (!existing) return null;
    const nextStatus =
      patch.status === 'new' ||
      patch.status === 'read' ||
      patch.status === 'resolved'
        ? patch.status
        : existing.status;
    const nextNote =
      patch.adminNote === undefined
        ? existing.admin_note
        : patch.adminNote === null
          ? null
          : patch.adminNote.trim().slice(0, 1000) || null;
    const updatedAt = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE feedback_messages SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?',
      )
      .bind(nextStatus, nextNote, updatedAt, id)
      .run();
    return mapFeedbackRow({
      ...existing,
      status: nextStatus,
      admin_note: nextNote,
      updated_at: updatedAt,
    });
  }

  async deleteFeedback(id: string): Promise<boolean> {
    const res = await this.db
      .prepare('DELETE FROM feedback_messages WHERE id = ?')
      .bind(id)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }
}
