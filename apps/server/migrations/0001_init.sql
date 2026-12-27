-- BrickDesk Sync 统一数据库结构（同时兼容 Cloudflare D1 与 Node.js SQLite）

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
