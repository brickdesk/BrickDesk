import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

interface AccountRow {
  sync_key: string;
  email: string | null;
  label: string | null;
  created_at: string;
  last_sync_at: string | null;
}

interface EmailCodeRow {
  email: string;
  code: string;
  expires_at: number;
  attempts: number;
}

interface SeqRow {
  seq: number;
}

interface PayloadRow {
  payload: string;
  updated_at: string;
  server_seq: number;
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
  const category = (
    row.category === 'bug' || row.category === 'feature' ? row.category : 'general'
  ) as FeedbackCategory;
  const status = (
    row.status === 'read' || row.status === 'resolved' ? row.status : 'new'
  ) as FeedbackStatus;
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
 * 基于 Node.js 原生 node:sqlite 的 VPS 单文件 SQLite 存储驱动
 */
export class SqliteSyncStore implements ISyncStore {
  readonly driver = 'sqlite' as const;
  private readonly db: DatabaseSync;

  constructor(dbPath = './data/brickdesk.sqlite') {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS accounts (
        sync_key TEXT PRIMARY KEY,
        email TEXT UNIQUE,
        label TEXT,
        created_at TEXT NOT NULL,
        last_sync_at TEXT
      );

      CREATE TABLE IF NOT EXISTS email_codes (
        email TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS sequences (
        sync_key TEXT PRIMARY KEY,
        seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS pages (
        sync_key TEXT NOT NULL,
        date TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        server_seq INTEGER NOT NULL,
        PRIMARY KEY (sync_key, date)
      );

      CREATE TABLE IF NOT EXISTS blocks (
        sync_key TEXT NOT NULL,
        id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        server_seq INTEGER NOT NULL,
        PRIMARY KEY (sync_key, id)
      );

      CREATE TABLE IF NOT EXISTS settings (
        sync_key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        server_seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS feedback_messages (
        id TEXT PRIMARY KEY,
        name TEXT,
        contact TEXT,
        category TEXT NOT NULL DEFAULT 'general',
        content TEXT NOT NULL,
        page_url TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        admin_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pages_seq ON pages(sync_key, server_seq);
      CREATE INDEX IF NOT EXISTS idx_blocks_seq ON blocks(sync_key, server_seq);
      CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON feedback_messages(status, created_at);
    `);

    // 兼容旧版 accounts 表结构（补充 label / last_sync_at 字段）
    const cols = this.db
      .prepare('PRAGMA table_info(accounts)')
      .all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('label')) {
      this.db.exec('ALTER TABLE accounts ADD COLUMN label TEXT');
    }
    if (!names.has('last_sync_at')) {
      this.db.exec('ALTER TABLE accounts ADD COLUMN last_sync_at TEXT');
    }
  }

  private nextSeq(syncKey: string): number {
    this.db
      .prepare(
        `INSERT INTO sequences (sync_key, seq) VALUES (?, 1)
         ON CONFLICT(sync_key) DO UPDATE SET seq = seq + 1`,
      )
      .run(syncKey);
    const row = this.db
      .prepare('SELECT seq FROM sequences WHERE sync_key = ?')
      .get(syncKey) as SeqRow | undefined;
    return row?.seq ?? 1;
  }

  private getCurrentSeq(syncKey: string): number {
    const row = this.db
      .prepare('SELECT seq FROM sequences WHERE sync_key = ?')
      .get(syncKey) as SeqRow | undefined;
    return row?.seq ?? 0;
  }

  async createOrUpdateEmailCode(
    email: string,
    code: string,
    ttlSeconds = 300,
  ): Promise<void> {
    const normalized = email.trim().toLowerCase();
    const expiresAt = Date.now() + ttlSeconds * 1000;
    this.db
      .prepare(
        `INSERT INTO email_codes (email, code, expires_at, attempts)
         VALUES (?, ?, ?, 0)
         ON CONFLICT(email) DO UPDATE SET
           code = excluded.code,
           expires_at = excluded.expires_at,
           attempts = 0`,
      )
      .run(normalized, code, expiresAt);
  }

  async verifyEmailCodeAndIssueSyncKey(
    email: string,
    code: string,
  ): Promise<{ ok: true; syncKey: string } | { ok: false; message: string }> {
    const normalized = email.trim().toLowerCase();
    const row = this.db
      .prepare(
        'SELECT email, code, expires_at, attempts FROM email_codes WHERE email = ?',
      )
      .get(normalized) as EmailCodeRow | undefined;

    if (!row) {
      return { ok: false, message: '请先获取邮箱验证码' };
    }
    if (Date.now() > row.expires_at) {
      this.db.prepare('DELETE FROM email_codes WHERE email = ?').run(normalized);
      return { ok: false, message: '验证码已过期，请重新发送' };
    }
    if (row.attempts >= MAX_CODE_ATTEMPTS) {
      this.db.prepare('DELETE FROM email_codes WHERE email = ?').run(normalized);
      return { ok: false, message: '尝试次数过多，请重新获取验证码' };
    }
    if (row.code !== code.trim()) {
      this.db
        .prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?')
        .run(normalized);
      return { ok: false, message: '验证码不正确' };
    }

    this.db.prepare('DELETE FROM email_codes WHERE email = ?').run(normalized);

    const existing = this.db
      .prepare('SELECT sync_key FROM accounts WHERE email = ?')
      .get(normalized) as { sync_key: string } | undefined;

    if (existing) {
      return { ok: true, syncKey: existing.sync_key };
    }

    const syncKey = generateSyncKey();
    this.db
      .prepare(
        'INSERT INTO accounts (sync_key, email, label, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(syncKey, normalized, null, new Date().toISOString());

    return { ok: true, syncKey };
  }

  async createQuickAccount(
    label?: string,
  ): Promise<{ syncKey: string; createdAt: string }> {
    const syncKey = generateSyncKey();
    const createdAt = new Date().toISOString();
    const cleanLabel = label?.trim().slice(0, 80) || null;
    this.db
      .prepare(
        'INSERT INTO accounts (sync_key, email, label, created_at) VALUES (?, NULL, ?, ?)',
      )
      .run(syncKey, cleanLabel, createdAt);
    return { syncKey, createdAt };
  }

  async validateSyncKey(syncKey: string): Promise<boolean> {
    if (!syncKey.trim()) return false;
    const row = this.db
      .prepare('SELECT sync_key FROM accounts WHERE sync_key = ?')
      .get(syncKey.trim()) as { sync_key: string } | undefined;
    return Boolean(row);
  }

  async applyDelta(
    syncKey: string,
    req: SelfHostedSyncDeltaRequest,
  ): Promise<SelfHostedSyncDeltaResponse> {
    const sinceSeq = req.sinceCursor ? Number(req.sinceCursor) || 0 : 0;
    const nowIso = new Date().toISOString();
    let acceptedPages = 0;
    let acceptedBlocks = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const getPageStmt = this.db.prepare(
        'SELECT payload, updated_at, server_seq FROM pages WHERE sync_key = ? AND date = ?',
      );
      const upsertPageStmt = this.db.prepare(
        `INSERT INTO pages (sync_key, date, payload, updated_at, server_seq)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(sync_key, date) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at,
           server_seq = excluded.server_seq`,
      );

      for (const page of req.pages) {
        const existing = getPageStmt.get(syncKey, page.date) as
          | PayloadRow
          | undefined;
        const incomingTime = parseTimestamp(page.updatedAt);
        const existingTime = existing ? parseTimestamp(existing.updated_at) : -1;
        if (!existing || incomingTime > existingTime) {
          const seq = this.nextSeq(syncKey);
          upsertPageStmt.run(
            syncKey,
            page.date,
            JSON.stringify(page),
            page.updatedAt,
            seq,
          );
          acceptedPages += 1;
        }
      }

      const getBlockStmt = this.db.prepare(
        'SELECT payload, updated_at, server_seq FROM blocks WHERE sync_key = ? AND id = ?',
      );
      const upsertBlockStmt = this.db.prepare(
        `INSERT INTO blocks (sync_key, id, payload, updated_at, deleted_at, server_seq)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(sync_key, id) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_seq = excluded.server_seq`,
      );

      for (const block of req.blocks) {
        const existing = getBlockStmt.get(syncKey, block.id) as
          | PayloadRow
          | undefined;
        const incomingTime = Math.max(
          parseTimestamp(block.updatedAt),
          parseTimestamp(block.deletedAt),
        );
        const existingTime = existing
          ? (() => {
              const prev = JSON.parse(existing.payload) as BrickBlock;
              return Math.max(
                parseTimestamp(prev.updatedAt),
                parseTimestamp(prev.deletedAt),
              );
            })()
          : -1;

        if (!existing || incomingTime > existingTime) {
          const seq = this.nextSeq(syncKey);
          upsertBlockStmt.run(
            syncKey,
            block.id,
            JSON.stringify(block),
            block.updatedAt,
            block.deletedAt ?? null,
            seq,
          );
          acceptedBlocks += 1;
        }
      }

      if (req.settings) {
        const existingSettings = this.db
          .prepare('SELECT updated_at FROM settings WHERE sync_key = ?')
          .get(syncKey) as { updated_at: string } | undefined;
        const incomingTime = parseTimestamp(req.settings.updatedAt);
        const existingTime = existingSettings
          ? parseTimestamp(existingSettings.updated_at)
          : -1;
        if (!existingSettings || incomingTime > existingTime) {
          const seq = this.nextSeq(syncKey);
          this.db
            .prepare(
              `INSERT INTO settings (sync_key, payload, updated_at, server_seq)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(sync_key) DO UPDATE SET
                 payload = excluded.payload,
                 updated_at = excluded.updated_at,
                 server_seq = excluded.server_seq`,
            )
            .run(
              syncKey,
              JSON.stringify(req.settings),
              req.settings.updatedAt,
              seq,
            );
        }
      }

      this.db
        .prepare('UPDATE accounts SET last_sync_at = ? WHERE sync_key = ?')
        .run(nowIso, syncKey);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const pageRows = this.db
      .prepare(
        'SELECT payload FROM pages WHERE sync_key = ? AND server_seq > ? ORDER BY server_seq ASC',
      )
      .all(syncKey, sinceSeq) as Array<{ payload: string }>;

    const blockRows = this.db
      .prepare(
        'SELECT payload FROM blocks WHERE sync_key = ? AND server_seq > ? ORDER BY server_seq ASC',
      )
      .all(syncKey, sinceSeq) as Array<{ payload: string }>;

    const settingsRow = this.db
      .prepare(
        'SELECT payload FROM settings WHERE sync_key = ? AND server_seq > ?',
      )
      .get(syncKey, sinceSeq) as { payload: string } | undefined;

    const latestSeq = this.getCurrentSeq(syncKey);

    return {
      ok: true,
      cursor: String(latestSeq),
      serverTime: nowIso,
      pages: pageRows.map((r) => JSON.parse(r.payload) as DailyPage),
      blocks: blockRows.map((r) => JSON.parse(r.payload) as BrickBlock),
      settings: settingsRow
        ? (JSON.parse(settingsRow.payload) as WorkspaceSettings)
        : undefined,
      acceptedPages,
      acceptedBlocks,
    };
  }

  async getFullSnapshot(syncKey: string): Promise<SyncSnapshot | null> {
    const pageRows = this.db
      .prepare('SELECT payload FROM pages WHERE sync_key = ?')
      .all(syncKey) as Array<{ payload: string }>;
    const blockRows = this.db
      .prepare('SELECT payload FROM blocks WHERE sync_key = ?')
      .all(syncKey) as Array<{ payload: string }>;
    const settingsRow = this.db
      .prepare('SELECT payload FROM settings WHERE sync_key = ?')
      .get(syncKey) as { payload: string } | undefined;

    if (pageRows.length === 0 && blockRows.length === 0 && !settingsRow) {
      return null;
    }

    return {
      schemaVersion: SYNC_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      deviceId: 'brickdesk-server',
      pages: pageRows.map((r) => JSON.parse(r.payload) as DailyPage),
      blocks: blockRows.map((r) => JSON.parse(r.payload) as BrickBlock),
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
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM pages WHERE sync_key = ?').run(syncKey);
      this.db.prepare('DELETE FROM blocks WHERE sync_key = ?').run(syncKey);

      const insertPage = this.db.prepare(
        'INSERT INTO pages (sync_key, date, payload, updated_at, server_seq) VALUES (?, ?, ?, ?, ?)',
      );
      for (const page of snapshot.pages) {
        insertPage.run(
          syncKey,
          page.date,
          JSON.stringify(page),
          page.updatedAt,
          this.nextSeq(syncKey),
        );
      }

      const insertBlock = this.db.prepare(
        'INSERT INTO blocks (sync_key, id, payload, updated_at, deleted_at, server_seq) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const block of snapshot.blocks) {
        insertBlock.run(
          syncKey,
          block.id,
          JSON.stringify(block),
          block.updatedAt,
          block.deletedAt ?? null,
          this.nextSeq(syncKey),
        );
      }

      if (snapshot.settings) {
        this.db
          .prepare(
            `INSERT INTO settings (sync_key, payload, updated_at, server_seq)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(sync_key) DO UPDATE SET
               payload = excluded.payload,
               updated_at = excluded.updated_at,
               server_seq = excluded.server_seq`,
          )
          .run(
            syncKey,
            JSON.stringify(snapshot.settings),
            snapshot.settings.updatedAt,
            this.nextSeq(syncKey),
          );
      }

      this.db
        .prepare('UPDATE accounts SET last_sync_at = ? WHERE sync_key = ?')
        .run(nowIso, syncKey);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async getAdminStats(): Promise<AdminStats> {
    const accounts = this.db
      .prepare('SELECT COUNT(*) AS c FROM accounts')
      .get() as { c: number };
    const pages = this.db
      .prepare('SELECT COUNT(*) AS c FROM pages')
      .get() as { c: number };
    const blocks = this.db
      .prepare('SELECT COUNT(*) AS c FROM blocks WHERE deleted_at IS NULL')
      .get() as { c: number };
    const fbTotal = this.db
      .prepare('SELECT COUNT(*) AS c FROM feedback_messages')
      .get() as { c: number };
    const fbNew = this.db
      .prepare(
        "SELECT COUNT(*) AS c FROM feedback_messages WHERE status = 'new'",
      )
      .get() as { c: number };
    return {
      accountCount: accounts.c,
      pageCount: pages.c,
      blockCount: blocks.c,
      feedbackTotal: fbTotal.c,
      feedbackNew: fbNew.c,
    };
  }

  async listAccounts(): Promise<AccountSummary[]> {
    const rows = this.db
      .prepare(
        `SELECT a.sync_key, a.email, a.label, a.created_at, a.last_sync_at,
                (SELECT COUNT(*) FROM pages p WHERE p.sync_key = a.sync_key) AS page_count,
                (SELECT COUNT(*) FROM blocks b WHERE b.sync_key = a.sync_key AND b.deleted_at IS NULL) AS block_count
         FROM accounts a
         ORDER BY a.created_at DESC
         LIMIT 200`,
      )
      .all() as unknown as Array<AccountRow & { page_count: number; block_count: number }>;

    return rows.map((r) => ({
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
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM pages WHERE sync_key = ?').run(key);
      this.db.prepare('DELETE FROM blocks WHERE sync_key = ?').run(key);
      this.db.prepare('DELETE FROM settings WHERE sync_key = ?').run(key);
      this.db.prepare('DELETE FROM sequences WHERE sync_key = ?').run(key);
      const res = this.db
        .prepare('DELETE FROM accounts WHERE sync_key = ?')
        .run(key) as { changes: number };
      this.db.exec('COMMIT');
      return res.changes > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async getSiteConfig(): Promise<SiteConfigData> {
    const row = this.db
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ?')
      .get('public') as { value: string; updated_at: string } | undefined;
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
    this.db
      .prepare(
        `INSERT INTO site_config (key, value, updated_at)
         VALUES ('public', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(next), updatedAt);
    return next;
  }

  async getRuntimeIntegrations(): Promise<RuntimeIntegrationsConfig> {
    const row = this.db
      .prepare('SELECT value, updated_at FROM site_config WHERE key = ?')
      .get('runtime_secrets') as { value: string; updated_at: string } | undefined;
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
    this.db
      .prepare(
        `INSERT INTO site_config (key, value, updated_at)
         VALUES ('runtime_secrets', ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(next), updatedAt);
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
    this.db
      .prepare(
        `INSERT INTO feedback_messages
          (id, name, contact, category, content, page_url, status, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    return record;
  }

  async listFeedback(status?: FeedbackStatus): Promise<FeedbackRecord[]> {
    const rows = status
      ? (this.db
          .prepare(
            'SELECT * FROM feedback_messages WHERE status = ? ORDER BY created_at DESC LIMIT 200',
          )
          .all(status) as unknown as FeedbackRow[])
      : (this.db
          .prepare(
            'SELECT * FROM feedback_messages ORDER BY created_at DESC LIMIT 200',
          )
          .all() as unknown as FeedbackRow[]);
    return rows.map(mapFeedbackRow);
  }

  async updateFeedback(
    id: string,
    patch: UpdateFeedbackInput,
  ): Promise<FeedbackRecord | null> {
    const existing = this.db
      .prepare('SELECT * FROM feedback_messages WHERE id = ?')
      .get(id) as FeedbackRow | undefined;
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
    this.db
      .prepare(
        'UPDATE feedback_messages SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?',
      )
      .run(nextStatus, nextNote, updatedAt, id);
    return mapFeedbackRow({
      ...existing,
      status: nextStatus,
      admin_note: nextNote,
      updated_at: updatedAt,
    });
  }

  async deleteFeedback(id: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM feedback_messages WHERE id = ?')
      .run(id) as { changes: number };
    return res.changes > 0;
  }

  close(): void {
    this.db.close();
  }
}
