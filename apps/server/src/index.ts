import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createSyncApp } from './app.js';
import { SqliteSyncStore } from './stores/sqlite-store.js';

function loadLocalEnvFile(filePath: string): void {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadLocalEnvFile(resolve(process.cwd(), '.env'));

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const dbPath = process.env.BRICKDESK_DB_PATH ?? './data/brickdesk.sqlite';

const store = new SqliteSyncStore(dbPath);
const app = createSyncApp(store, {
  env: {
    CORS_ORIGIN: process.env.CORS_ORIGIN,
    ADMIN_PATH: process.env.ADMIN_PATH,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAIL_FROM: process.env.MAIL_FROM,
    MAIL_WEBHOOK_URL: process.env.MAIL_WEBHOOK_URL,
    MAIL_WEBHOOK_TOKEN: process.env.MAIL_WEBHOOK_TOKEN,
    ADMIN_NOTIFY_EMAIL: process.env.ADMIN_NOTIFY_EMAIL,
    NOTIFY_WEBHOOK_URL: process.env.NOTIFY_WEBHOOK_URL,
    ADMIN_AI_BASE_URL: process.env.ADMIN_AI_BASE_URL,
    ADMIN_AI_API_KEY: process.env.ADMIN_AI_API_KEY,
    ADMIN_AI_MODEL: process.env.ADMIN_AI_MODEL,
  },
});

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname: host,
  },
  (info) => {
    console.info(
      `[BrickDesk Sync Server] VPS SQLite 模式已启动：http://${info.address}:${info.port}（数据库：${dbPath}）`,
    );
  },
);

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
