import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
  DailyPage,
  FocusBlock,
  SelfHostedQuickKeyResponse,
  SelfHostedSyncDeltaResponse,
  SelfHostedVerifyEmailResponse,
} from '@brickdesk/core';
import { createSyncApp } from './app.js';
import {
  D1SyncStore,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
} from './stores/d1-store.js';
import { SqliteSyncStore } from './stores/sqlite-store.js';
import type { ISyncStore } from './stores/types.js';

function createMockD1FromSqlite(initSql: string): {
  d1: D1DatabaseLike;
  close: () => void;
} {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(initSql);

  const makeStmt = (
    query: string,
    bound: unknown[] = [],
  ): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return makeStmt(query, values);
    },
    async first<T = unknown>() {
      const row = sqlite
        .prepare(query)
        .get(...(bound as SQLInputValue[])) as T | undefined;
      return row ?? null;
    },
    async all<T = unknown>() {
      const rows = sqlite
        .prepare(query)
        .all(...(bound as SQLInputValue[])) as T[];
      return { results: rows, success: true };
    },
    async run() {
      const res = sqlite
        .prepare(query)
        .run(...(bound as SQLInputValue[])) as { changes: number };
      return { success: true, meta: { changes: Number(res.changes) } };
    },
  });

  const d1: D1DatabaseLike = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = unknown>(
      statements: D1PreparedStatementLike[],
    ): Promise<D1ResultLike<T>[]> {
      sqlite.exec('BEGIN IMMEDIATE');
      const results: D1ResultLike<T>[] = [];
      try {
        for (const stmt of statements) {
          results.push((await stmt.run()) as D1ResultLike<T>);
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
  };

  return { d1, close: () => sqlite.close() };
}

async function runSuiteForStore(label: string, store: ISyncStore) {
  let capturedCode = '';
  const adminPath = 'bd-ops-test-path-9f1a';
  const adminPassword = 'StrongTestPassword#2026';

  const app = createSyncApp(store, {
    env: {
      ADMIN_PATH: adminPath,
      ADMIN_PASSWORD: adminPassword,
      ADMIN_SESSION_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      CORS_ORIGIN: 'https://www.brickdesk.cn,https://brickdesk.cn',
    },
    onEmailCodeGenerated: (_email, code) => {
      capturedCode = code;
    },
  });

  // 1. 静态 robots.txt & 健康检查
  const robotsRes = await app.request('/robots.txt');
  assert.equal(robotsRes.status, 200);
  assert.match(await robotsRes.text(), /Disallow:\s*\//);

  const healthRes = await app.request('/v1/health');
  assert.equal(healthRes.status, 200, `[${label}] 健康检查应返回 200`);

  // 2. 非法 Sync Key 拦截
  const badAuthRes = await app.request('/v1/health', {
    headers: { 'X-Sync-Key': 'sk_invalid' },
  });
  assert.equal(badAuthRes.status, 401, `[${label}] 非法密钥应返回 401`);

  // 3. 爬虫 UA 写接口拦截（403）
  const crawlerRes = await app.request('/v1/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'GPTBot/1.0',
    },
    body: JSON.stringify({ content: 'bot probe' }),
  });
  assert.equal(crawlerRes.status, 403, `[${label}] 爬虫写接口应返回 403`);

  // 4. 一键生成 Sync Key
  const quickRes = await app.request('/v1/auth/quick-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: '测试快速密钥' }),
  });
  assert.equal(quickRes.status, 200);
  const quickData = (await quickRes.json()) as SelfHostedQuickKeyResponse;
  assert.ok(quickData.syncKey.startsWith('sk_'));

  // 5. 邮箱验证码 -> 换取 Sync Key
  const codeRes = await app.request('/v1/auth/email-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'hello@brickdesk.cn' }),
  });
  assert.equal(codeRes.status, 200);
  assert.equal(capturedCode.length, 6);

  const verifyRes = await app.request('/v1/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'hello@brickdesk.cn',
      code: capturedCode,
      deviceId: 'device-a',
    }),
  });
  assert.equal(verifyRes.status, 200);
  const verifyData = (await verifyRes.json()) as SelfHostedVerifyEmailResponse;
  assert.equal(verifyData.ok, true);
  const syncKey = verifyData.syncKey;

  // 6. 双向增量同步 + LWW + 游标拉取
  const pageA: DailyPage = {
    date: '2026-12-25',
    title: '2026-12-25 工作台',
    blockIds: ['b-1'],
    createdAt: '2026-12-25T01:00:00.000Z',
    updatedAt: '2026-12-25T01:00:00.000Z',
  };
  const blockA: FocusBlock = {
    id: 'b-1',
    type: 'focus-block',
    pageDate: '2026-12-25',
    order: 0,
    title: '初始聚焦',
    collapsed: false,
    createdAt: '2026-12-25T01:00:00.000Z',
    updatedAt: '2026-12-25T01:00:00.000Z',
    deletedAt: null,
    data: {
      tasks: [],
      timer: {
        mode: 'pomodoro',
        status: 'idle',
        activeTaskId: null,
        pomodoroDurationMinutes: 25,
        remainingSeconds: 1500,
        elapsedSeconds: 0,
        startedAt: null,
      },
    },
  };

  const pushARes = await app.request('/v1/sync/delta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Key': syncKey },
    body: JSON.stringify({
      deviceId: 'device-a',
      sinceCursor: null,
      pages: [pageA],
      blocks: [blockA],
    }),
  });
  assert.equal(pushARes.status, 200);
  const pushAData = (await pushARes.json()) as SelfHostedSyncDeltaResponse;
  assert.equal(pushAData.acceptedPages, 1);
  assert.equal(pushAData.acceptedBlocks, 1);

  const pushBRes = await app.request('/v1/sync/delta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Key': syncKey },
    body: JSON.stringify({
      deviceId: 'device-b',
      sinceCursor: null,
      pages: [],
      blocks: [
        {
          ...blockA,
          title: '设备 B 更新后的聚焦',
          updatedAt: '2026-12-25T02:00:00.000Z',
        },
      ],
    }),
  });
  assert.equal(pushBRes.status, 200);
  const pushBData = (await pushBRes.json()) as SelfHostedSyncDeltaResponse;
  assert.equal(pushBData.acceptedBlocks, 1);
  assert.equal(pushBData.pages.length, 1);

  const pullARes = await app.request('/v1/sync/delta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Key': syncKey },
    body: JSON.stringify({
      deviceId: 'device-a',
      sinceCursor: pushAData.cursor,
      pages: [],
      blocks: [],
    }),
  });
  assert.equal(pullARes.status, 200);
  const pullAData = (await pullARes.json()) as SelfHostedSyncDeltaResponse;
  assert.equal(pullAData.blocks.length, 1);
  assert.equal(pullAData.blocks[0]?.title, '设备 B 更新后的聚焦');

  // 7. 全量快照读写
  const snapGet = await app.request('/v1/sync/snapshot', {
    headers: { 'X-Sync-Key': syncKey },
  });
  assert.equal(snapGet.status, 200);
  const snapBody = await snapGet.json();
  const snapPut = await app.request('/v1/sync/snapshot', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Key': syncKey },
    body: JSON.stringify(snapBody),
  });
  assert.equal(snapPut.status, 200);

  // 8. 公开配置与用户反馈
  const pubCfgRes = await app.request('/v1/public/config');
  assert.equal(pubCfgRes.status, 200);

  const fbRes = await app.request('/v1/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: '林工',
      contact: 'lin@example.com',
      category: 'feature',
      content: '希望增加周视图统计',
    }),
  });
  assert.equal(fbRes.status, 200);
  const fbData = (await fbRes.json()) as { ok: boolean; id: string };
  assert.equal(fbData.ok, true);

  // 9. 随机路径管理后台全流程
  const adminPage = await app.request(`/${adminPath}`);
  assert.equal(adminPage.status, 200);
  assert.match(adminPage.headers.get('X-Robots-Tag') ?? '', /noindex/i);

  const unauthRes = await app.request(`/${adminPath}/api/overview`);
  assert.equal(unauthRes.status, 401);

  const wrongPwRes = await app.request(`/${adminPath}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'wrong' }),
  });
  assert.equal(wrongPwRes.status, 401);

  const loginRes = await app.request(`/${adminPath}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword }),
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie') ?? '';
  const cookieHeader = setCookie.split(';')[0] ?? '';
  assert.ok(cookieHeader.startsWith('bd_admin_session='));

  const cfgSaveRes = await app.request(`/${adminPath}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({ announcement: '欢迎体验新版同步服务' }),
  });
  assert.equal(cfgSaveRes.status, 200);

  const pubCfgAfter = (await (await app.request('/v1/public/config')).json()) as {
    announcement: string;
  };
  assert.equal(pubCfgAfter.announcement, '欢迎体验新版同步服务');

  const fbList = (await (
    await app.request(`/${adminPath}/api/feedback`, {
      headers: { Cookie: cookieHeader },
    })
  ).json()) as { items: Array<{ id: string }> };
  assert.equal(fbList.items.length, 1);

  const fbPatch = await app.request(`/${adminPath}/api/feedback/${fbData.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({ status: 'resolved', adminNote: '已排期' }),
  });
  assert.equal(fbPatch.status, 200);

  const fbDel = await app.request(`/${adminPath}/api/feedback/${fbData.id}`, {
    method: 'DELETE',
    headers: { Cookie: cookieHeader },
  });
  assert.equal(fbDel.status, 200);

  const revokeRes = await app.request(
    `/${adminPath}/api/accounts/${encodeURIComponent(quickData.syncKey)}`,
    { method: 'DELETE', headers: { Cookie: cookieHeader } },
  );
  assert.equal(revokeRes.status, 200);

  const revokedCheck = await app.request('/v1/health', {
    headers: { 'X-Sync-Key': quickData.syncKey },
  });
  assert.equal(revokedCheck.status, 401);

  console.info(`[BrickDesk Smoke Test] [${label}] 全部端到端校验通过`);
}

async function main() {
  const sqliteStore = new SqliteSyncStore(':memory:');
  try {
    await runSuiteForStore('SQLite', sqliteStore);
  } finally {
    sqliteStore.close();
  }

  const initSql = readFileSync(
    resolve(process.cwd(), 'migrations/0001_init.sql'),
    'utf8',
  );
  const mockD1 = createMockD1FromSqlite(initSql);
  try {
    const d1Store = new D1SyncStore(mockD1.d1);
    await runSuiteForStore('Cloudflare-D1', d1Store);
  } finally {
    mockD1.close();
  }
}

void main();
