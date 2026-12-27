import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function loadEnv(filePath) {
  if (!existsSync(filePath)) return {};
  const map = {};
  for (const raw of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return map;
}

async function run() {
  const rootEnv = { ...loadEnv(resolve(process.cwd(), '../../.env')), ...loadEnv(resolve(process.cwd(), '.env')), ...process.env };
  const token = rootEnv.CLOUDFLARE_API_TOKEN;
  const accountId = rootEnv.CLOUDFLARE_ACCOUNT_ID;
  const dbName = rootEnv.D1_DATABASE_NAME || 'brickdesk-sync-db';
  const outPath = resolve(process.cwd(), rootEnv.BRICKDESK_DB_PATH || './data/brickdesk.sqlite');

  if (!token || !accountId) {
    throw new Error('缺少 CLOUDFLARE_API_TOKEN 或 CLOUDFLARE_ACCOUNT_ID 环境变量');
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  // 1. 查找 D1 database_id
  let dbId = rootEnv.D1_DATABASE_ID;
  if (!dbId) {
    const listRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database`,
      { headers },
    );
    const listJson = await listRes.json();
    const match = (listJson.result || []).find((d) => d.name === dbName);
    if (!match) throw new Error(`未找到 D1 数据库：${dbName}`);
    dbId = match.uuid;
  }

  console.info(`[Migrate] 正在从 Cloudflare D1 (${dbName} / ${dbId}) 导出 SQL...`);

  // 2. 启动导出任务并轮询直到完成
  let payload = { output_format: 'polling' };
  let signedUrl = null;
  let bookmark = undefined;

  for (let i = 0; i < 60; i += 1) {
    const expRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${dbId}/export`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(bookmark ? { ...payload, current_bookmark: bookmark } : payload),
      },
    );
    const expJson = await expRes.json();
    if (!expJson.success) {
      throw new Error(`D1 导出失败：${JSON.stringify(expJson.errors)}`);
    }
    const result = expJson.result || {};
    if (result.status === 'complete' && result.result?.signed_url) {
      signedUrl = result.result.signed_url;
      break;
    }
    if (result.at_bookmark) {
      bookmark = result.at_bookmark;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (!signedUrl) {
    throw new Error('等待 D1 导出超时');
  }

  const sqlRes = await fetch(signedUrl);
  if (!sqlRes.ok) {
    throw new Error(`下载 D1 导出文件失败：HTTP ${sqlRes.status}`);
  }
  const sqlText = await sqlRes.text();

  // 3. 备份 SQL 并导入到本地 SQLite 文件
  mkdirSync(dirname(outPath), { recursive: true });
  const sqlDumpPath = `${outPath}.dump.sql`;
  writeFileSync(sqlDumpPath, sqlText, 'utf8');

  const db = new DatabaseSync(outPath);
  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(sqlText);
  } finally {
    db.close();
  }

  console.info(`[Migrate] 迁移完成！本地 SQLite 文件：${outPath}`);
  console.info(`[Migrate] 原始 SQL 备份：${sqlDumpPath}`);
}

run().catch((err) => {
  console.error('[Migrate] 失败：', err);
  process.exit(1);
});
