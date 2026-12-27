import { randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT_DIR = process.cwd();
const ENV_PATH = resolve(ROOT_DIR, '.env');
const WRANGLER_TOML_PATH = resolve(ROOT_DIR, 'apps/server/wrangler.toml');
const WRANGLER_EXAMPLE_PATH = resolve(ROOT_DIR, 'apps/server/wrangler.example.toml');
const MIGRATION_SQL_PATH = resolve(ROOT_DIR, 'apps/server/migrations/0001_init.sql');
const WEB_DIST_DIR = resolve(ROOT_DIR, 'apps/web/dist');

let ZONE_NAME = '';
let D1_DB_NAME = '';
let WORKER_NAME = '';
let PAGES_PROJECT_NAME = '';
let WWW_HOST = '';
let SYNC_HOST = '';

function parseEnv(content) {
  const map = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return map;
}

function appendEnvVars(vars) {
  let content = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';
  if (content.length > 0 && !content.endsWith('\n')) {
    content += '\n';
  }
  for (const [k, v] of Object.entries(vars)) {
    content += `${k}=${v}\n`;
  }
  writeFileSync(ENV_PATH, content, 'utf8');
}

function generateStrongPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-';
  const bytes = randomBytes(24);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function loadOrInitEnv() {
  if (!existsSync(ENV_PATH)) {
    throw new Error('缺少根目录 .env 文件（需包含 CLOUDFLARE_API_TOKEN 与 CLOUDFLARE_ACCOUNT_ID）');
  }
  const envMap = parseEnv(readFileSync(ENV_PATH, 'utf8'));
  const toPersist = {};

  if (!envMap.ADMIN_PATH) {
    envMap.ADMIN_PATH = `bd-ops-${randomBytes(8).toString('hex')}`;
    toPersist.ADMIN_PATH = envMap.ADMIN_PATH;
  }
  if (!envMap.ADMIN_PASSWORD) {
    envMap.ADMIN_PASSWORD = generateStrongPassword();
    toPersist.ADMIN_PASSWORD = envMap.ADMIN_PASSWORD;
  }
  if (!envMap.ADMIN_SESSION_SECRET) {
    envMap.ADMIN_SESSION_SECRET = randomBytes(32).toString('hex');
    toPersist.ADMIN_SESSION_SECRET = envMap.ADMIN_SESSION_SECRET;
  }
  if (Object.keys(toPersist).length > 0) {
    appendEnvVars(toPersist);
    console.info('[Deploy] 已自动生成高熵随机后台凭据并持久化写入本地 .env');
  }

  if (!envMap.CLOUDFLARE_API_TOKEN || !envMap.CLOUDFLARE_ACCOUNT_ID) {
    throw new Error('.env 中缺少 CLOUDFLARE_API_TOKEN 或 CLOUDFLARE_ACCOUNT_ID');
  }

  ZONE_NAME = envMap.CF_ZONE_NAME || process.env.CF_ZONE_NAME || '';
  WWW_HOST = envMap.CF_WWW_HOST || process.env.CF_WWW_HOST || (ZONE_NAME ? `www.${ZONE_NAME}` : '');
  SYNC_HOST = envMap.CF_SYNC_HOST || process.env.CF_SYNC_HOST || (ZONE_NAME ? `sync.${ZONE_NAME}` : '');
  D1_DB_NAME = envMap.CF_D1_DB_NAME || process.env.CF_D1_DB_NAME || 'brickdesk-sync-db';
  WORKER_NAME = envMap.CF_WORKER_NAME || process.env.CF_WORKER_NAME || 'brickdesk-sync';
  PAGES_PROJECT_NAME = envMap.CF_PAGES_PROJECT_NAME || process.env.CF_PAGES_PROJECT_NAME || 'brickdesk-web';

  if (!ZONE_NAME) {
    throw new Error('.env 中缺少 CF_ZONE_NAME（请参考 .env.example 配置域名与资源名）');
  }
  return envMap;
}

function runCmd(cmd, cwd = ROOT_DIR, extraEnv = {}) {
  console.info(`[CMD] ${cmd}`);
  execSync(cmd, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

async function cfRequest(token, path, options = {}, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      });
      const json = await res.json().catch(() => ({
        success: false,
        errors: [{ message: `HTTP ${res.status}` }],
      }));
      return { status: res.status, json };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  throw lastErr;
}

async function ensureD1Database(token, accountId) {
  const list = await cfRequest(token, `/accounts/${accountId}/d1/database`);
  if (!list.json.success) {
    throw new Error(`查询 D1 数据库失败：${JSON.stringify(list.json.errors)}`);
  }
  let db = (list.json.result || []).find((d) => d.name === D1_DB_NAME);
  if (!db) {
    console.info(`[D1] 创建数据库 ${D1_DB_NAME}...`);
    const created = await cfRequest(token, `/accounts/${accountId}/d1/database`, {
      method: 'POST',
      body: JSON.stringify({ name: D1_DB_NAME }),
    });
    if (!created.json.success) {
      throw new Error(`创建 D1 数据库失败：${JSON.stringify(created.json.errors)}`);
    }
    db = created.json.result;
  } else {
    console.info(`[D1] 复用已有数据库 ${D1_DB_NAME} (${db.uuid})`);
  }

  // 更新 apps/server/wrangler.toml（不存在时自动从 wrangler.example.toml 初始化）
  let toml = '';
  if (existsSync(WRANGLER_TOML_PATH)) {
    toml = readFileSync(WRANGLER_TOML_PATH, 'utf8');
  } else if (existsSync(WRANGLER_EXAMPLE_PATH)) {
    toml = readFileSync(WRANGLER_EXAMPLE_PATH, 'utf8')
      .replace(/^name\s*=\s*"[^"]*"/m, `name = "${WORKER_NAME}"`)
      .replace(/pattern\s*=\s*"[^"]*"/, `pattern = "${SYNC_HOST}"`)
      .replace(/CORS_ORIGIN\s*=\s*"[^"]*"/, `CORS_ORIGIN = "https://${WWW_HOST},https://${ZONE_NAME}"`)
      .replace(/database_name\s*=\s*"[^"]*"/, `database_name = "${D1_DB_NAME}"`);
    console.info('[Workers] 未检测到本地 wrangler.toml，已根据 wrangler.example.toml 与 .env 自动生成');
  }
  if (toml) {
    if (toml.includes('database_id =')) {
      toml = toml.replace(/database_id\s*=\s*"[^"]*"/, `database_id = "${db.uuid}"`);
    }
    writeFileSync(WRANGLER_TOML_PATH, toml, 'utf8');
  }

  // 执行幂等初始化 SQL
  const sql = readFileSync(MIGRATION_SQL_PATH, 'utf8');
  const execRes = await cfRequest(
    token,
    `/accounts/${accountId}/d1/database/${db.uuid}/query`,
    {
      method: 'POST',
      body: JSON.stringify({ sql }),
    },
  );
  if (!execRes.json.success) {
    throw new Error(`执行 D1 初始化迁移失败：${JSON.stringify(execRes.json.errors)}`);
  }
  console.info('[D1] 数据库结构迁移完成（0001_init.sql）');
  return db.uuid;
}

async function putWorkerSecret(token, accountId, name, text) {
  if (!text) return;
  const res = await cfRequest(
    token,
    `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/secrets`,
    {
      method: 'PUT',
      body: JSON.stringify({ name, text, type: 'secret_text' }),
    },
  );
  if (!res.json.success) {
    throw new Error(`写入 Worker Secret ${name} 失败：${JSON.stringify(res.json.errors)}`);
  }
}

async function ensurePagesProject(token, accountId) {
  const list = await cfRequest(token, `/accounts/${accountId}/pages/projects`);
  if (!list.json.success) {
    throw new Error(`查询 Pages 项目失败：${JSON.stringify(list.json.errors)}`);
  }
  const existing = (list.json.result || []).find((p) => p.name === PAGES_PROJECT_NAME);
  if (existing) {
    console.info(`[Pages] 复用已有项目 ${PAGES_PROJECT_NAME} (${existing.subdomain})`);
    return existing.subdomain;
  }
  console.info(`[Pages] 创建项目 ${PAGES_PROJECT_NAME}...`);
  const created = await cfRequest(token, `/accounts/${accountId}/pages/projects`, {
    method: 'POST',
    body: JSON.stringify({
      name: PAGES_PROJECT_NAME,
      production_branch: 'main',
    }),
  });
  if (!created.json.success) {
    console.warn(`[Pages] REST API 创建受限，改用 wrangler pages project create --force...`);
    runCmd(
      `npx wrangler pages project create ${PAGES_PROJECT_NAME} --production-branch=main --force`,
      ROOT_DIR,
      { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId },
    );
    const retryList = await cfRequest(token, `/accounts/${accountId}/pages/projects`);
    const retryMatch = (retryList.json.result || []).find((p) => p.name === PAGES_PROJECT_NAME);
    if (!retryMatch) {
      throw new Error(`创建 Pages 项目失败：${JSON.stringify(created.json.errors)}`);
    }
    return retryMatch.subdomain;
  }
  return created.json.result.subdomain;
}

async function ensureZoneDnsRecord(token, zoneId, desired) {
  const list = await cfRequest(
    token,
    `/zones/${zoneId}/dns_records?name=${encodeURIComponent(desired.name)}&type=${desired.type}`,
  );
  const existing = (list.json.result || [])[0];
  if (existing) {
    if (existing.content !== desired.content || existing.proxied !== desired.proxied) {
      const upd = await cfRequest(token, `/zones/${zoneId}/dns_records/${existing.id}`, {
        method: 'PUT',
        body: JSON.stringify(desired),
      });
      if (!upd.json.success) {
        throw new Error(`更新 DNS ${desired.name} 失败：${JSON.stringify(upd.json.errors)}`);
      }
      console.info(`[DNS] 已更新 ${desired.type} ${desired.name} -> ${desired.content}`);
    } else {
      console.info(`[DNS] 记录已存在 ${desired.type} ${desired.name} -> ${desired.content}`);
    }
    return;
  }
  const created = await cfRequest(token, `/zones/${zoneId}/dns_records`, {
    method: 'POST',
    body: JSON.stringify(desired),
  });
  if (!created.json.success) {
    throw new Error(`创建 DNS ${desired.name} 失败：${JSON.stringify(created.json.errors)}`);
  }
  console.info(`[DNS] 已创建 ${desired.type} ${desired.name} -> ${desired.content}`);
}

async function ensurePagesCustomDomain(token, accountId, domain) {
  const list = await cfRequest(
    token,
    `/accounts/${accountId}/pages/projects/${PAGES_PROJECT_NAME}/domains`,
  );
  const existing = (list.json.result || []).find((d) => d.name === domain);
  if (existing) {
    console.info(`[Pages Domain] 已绑定 ${domain}（状态：${existing.status}）`);
    return;
  }
  const created = await cfRequest(
    token,
    `/accounts/${accountId}/pages/projects/${PAGES_PROJECT_NAME}/domains`,
    {
      method: 'POST',
      body: JSON.stringify({ name: domain }),
    },
  );
  if (!created.json.success) {
    throw new Error(`绑定 Pages 自定义域名 ${domain} 失败：${JSON.stringify(created.json.errors)}`);
  }
  console.info(`[Pages Domain] 已提交绑定 ${domain}`);
}

async function ensureApexRedirectRule(token, zoneId) {
  const phaseRes = await cfRequest(
    token,
    `/zones/${zoneId}/rulesets/phases/http_request_dynamic_redirect/entrypoint`,
  );
  const rule = {
    action: 'redirect',
    description: 'BrickDesk apex 301 to www',
    enabled: true,
    expression: `(http.host eq "${ZONE_NAME}")`,
    action_parameters: {
      from_value: {
        status_code: 301,
        target_url: {
          expression: `concat("https://${WWW_HOST}", http.request.uri.path)`,
        },
        preserve_query_string: true,
      },
    },
  };

  if (phaseRes.status === 200 && phaseRes.json.success && phaseRes.json.result?.id) {
    const existingRules = (phaseRes.json.result.rules || []).filter(
      (r) => r.description !== rule.description,
    );
    const upd = await cfRequest(
      token,
      `/zones/${zoneId}/rulesets/${phaseRes.json.result.id}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          rules: [...existingRules, rule],
        }),
      },
    );
    if (!upd.json.success) {
      throw new Error(`更新 301 重定向规则失败：${JSON.stringify(upd.json.errors)}`);
    }
    console.info(`[Redirect] 已更新裸域 ${ZONE_NAME} -> https://${WWW_HOST} (301)`);
    return;
  }

  const created = await cfRequest(token, `/zones/${zoneId}/rulesets`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'BrickDesk Redirect Rules',
      kind: 'zone',
      phase: 'http_request_dynamic_redirect',
      rules: [rule],
    }),
  });
  if (!created.json.success) {
    throw new Error(`创建 301 重定向规则失败：${JSON.stringify(created.json.errors)}`);
  }
  console.info(`[Redirect] 已创建裸域 ${ZONE_NAME} -> https://${WWW_HOST} (301)`);
}

async function fetchWithRetry(url, options = {}, attempts = 12, delayMs = 4000) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, options);
      if (res.status < 500 || i === attempts - 1) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw lastErr;
}

async function verifyDeployment(env) {
  console.info('[Verify] 开始线上全链路验证...');

  // 1. 裸域 301 重定向（若本机 DNS 代理对新建裸域存在负缓存，回退 DoH + curl --resolve 直连边缘 IP 验证）
  let apexVerified = false;
  try {
    const apexRes = await fetchWithRetry(`https://${ZONE_NAME}/`, { redirect: 'manual' }, 2, 2000);
    const loc = apexRes.headers.get('location') || '';
    if (apexRes.status !== 301 || !loc.startsWith(`https://${WWW_HOST}`)) {
      throw new Error(`裸域 301 验证失败：status=${apexRes.status}, location=${loc}`);
    }
    console.info(`[Verify] OK: https://${ZONE_NAME}/ -> 301 ${loc}`);
    apexVerified = true;
  } catch (directErr) {
    console.warn(`[Verify] 直连裸域暂未就绪，尝试通过 Cloudflare DoH 边缘 IP 校验...`);
    const dohRes = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${ZONE_NAME}&type=A`,
      { headers: { Accept: 'application/dns-json' } },
    );
    const dohJson = await dohRes.json();
    const edgeIp = (dohJson.Answer || []).find((a) => a.type === 1)?.data;
    if (!edgeIp) {
      throw directErr;
    }
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const rawHeaders = execSync(
      `${curlBin} -sI --resolve ${ZONE_NAME}:443:${edgeIp} https://${ZONE_NAME}/`,
      { encoding: 'utf8' },
    );
    const statusMatch = rawHeaders.match(/HTTP\/\S+\s+(\d+)/i);
    const locMatch = rawHeaders.match(/^location:\s*(\S+)/im);
    const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
    const loc = locMatch ? locMatch[1].trim() : '';
    if (statusCode !== 301 || !loc.startsWith(`https://${WWW_HOST}`)) {
      throw new Error(`裸域边缘 301 验证失败：status=${statusCode}, location=${loc}`);
    }
    console.info(`[Verify] OK (Edge ${edgeIp}): https://${ZONE_NAME}/ -> 301 ${loc}`);
    apexVerified = true;
  }
  if (!apexVerified) {
    throw new Error('裸域 301 验证未通过');
  }

  // 2. 前端首页与静态 SEO 文件
  const homeRes = await fetchWithRetry(`https://${WWW_HOST}/`);
  const homeHtml = await homeRes.text();
  if (homeRes.status !== 200 || !homeHtml.includes('BrickDesk') || !homeHtml.includes(`https://${WWW_HOST}/`)) {
    throw new Error(`首页验证失败：status=${homeRes.status}`);
  }
  console.info(`[Verify] OK: https://${WWW_HOST}/ (200)`);

  for (const p of ['/robots.txt', '/sitemap.xml', '/llms.txt']) {
    const r = await fetchWithRetry(`https://${WWW_HOST}${p}`);
    if (r.status !== 200) throw new Error(`${WWW_HOST}${p} 返回 ${r.status}`);
    console.info(`[Verify] OK: https://${WWW_HOST}${p} (200)`);
  }

  // 3. 同步服务健康检查 / robots / 公开配置
  const healthRes = await fetchWithRetry(`https://${SYNC_HOST}/v1/health`);
  if (healthRes.status !== 200) throw new Error(`sync 健康检查失败：${healthRes.status}`);
  console.info(`[Verify] OK: https://${SYNC_HOST}/v1/health (200)`);

  const syncRobots = await fetchWithRetry(`https://${SYNC_HOST}/robots.txt`);
  const syncRobotsText = await syncRobots.text();
  if (syncRobots.status !== 200 || !syncRobotsText.includes('Disallow: /')) {
    throw new Error(`sync robots.txt 验证失败：${syncRobots.status}`);
  }
  console.info(`[Verify] OK: https://${SYNC_HOST}/robots.txt (Disallow: /)`);

  const pubCfg = await fetchWithRetry(`https://${SYNC_HOST}/v1/public/config`);
  if (pubCfg.status !== 200) throw new Error(`公开配置接口失败：${pubCfg.status}`);
  console.info(`[Verify] OK: https://${SYNC_HOST}/v1/public/config (200)`);

  // 4. 爬虫拦截验证
  const botRes = await fetch(`https://${SYNC_HOST}/v1/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'GPTBot/1.0' },
    body: JSON.stringify({ content: 'bot check' }),
  });
  if (botRes.status !== 403) throw new Error(`爬虫拦截验证失败：expected 403, got ${botRes.status}`);
  console.info(`[Verify] OK: 爬虫写接口已拦截 (403)`);

  // 5. 后台页面 + D1 读写闭环 + 吊销测试密钥
  const adminBase = `https://${SYNC_HOST}/${env.ADMIN_PATH}`;
  const adminPage = await fetchWithRetry(adminBase);
  if (adminPage.status !== 200 || !(adminPage.headers.get('x-robots-tag') || '').includes('noindex')) {
    throw new Error(`后台页验证失败：status=${adminPage.status}`);
  }
  console.info('[Verify] OK: 管理后台可访问且带 noindex');

  const quickRes = await fetch(`https://${SYNC_HOST}/v1/auth/quick-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: 'deploy-smoke-test' }),
  });
  const quickJson = await quickRes.json();
  if (!quickRes.ok || !quickJson.syncKey) {
    throw new Error(`quick-key 签发失败：${JSON.stringify(quickJson)}`);
  }

  const keyCheck = await fetch(`https://${SYNC_HOST}/v1/health`, {
    headers: { 'X-Sync-Key': quickJson.syncKey },
  });
  if (keyCheck.status !== 200) {
    throw new Error(`新签发 Sync Key 校验失败：${keyCheck.status}`);
  }

  const loginRes = await fetch(`${adminBase}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  if (loginRes.status !== 200) {
    throw new Error(`后台登录验证失败：${loginRes.status}`);
  }
  const cookieHeader = (loginRes.headers.get('set-cookie') || '').split(';')[0];

  const revokeRes = await fetch(
    `${adminBase}/api/accounts/${encodeURIComponent(quickJson.syncKey)}`,
    { method: 'DELETE', headers: { Cookie: cookieHeader } },
  );
  if (revokeRes.status !== 200) {
    throw new Error(`吊销测试密钥失败：${revokeRes.status}`);
  }

  const revokedCheck = await fetch(`https://${SYNC_HOST}/v1/health`, {
    headers: { 'X-Sync-Key': quickJson.syncKey },
  });
  if (revokedCheck.status !== 401) {
    throw new Error(`已吊销密钥应返回 401，实际返回 ${revokedCheck.status}`);
  }
  console.info('[Verify] OK: D1 密钥签发 -> 校验 -> 后台登录 -> 吊销(401)闭环通过');
}

async function main() {
  const env = loadOrInitEnv();
  const token = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;

  // 1. 全仓检查、测试与构建
  runCmd('pnpm typecheck');
  runCmd('pnpm --filter @brickdesk/server test:smoke');
  runCmd(
    'pnpm --filter @brickdesk/core --filter @brickdesk/ui --filter @brickdesk/web --filter @brickdesk/extension --filter @brickdesk/server build',
  );

  // 2. 获取 Zone ID
  const zoneRes = await cfRequest(token, `/zones?name=${ZONE_NAME}`);
  const zoneId = zoneRes.json.result?.[0]?.id;
  if (!zoneId) {
    throw new Error(`未找到 Cloudflare Zone：${ZONE_NAME}`);
  }

  // 3. 初始化 D1
  const dbId = await ensureD1Database(token, accountId);

  // 4. 部署 Workers（SYNC_HOST）
  const cfEnv = {
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: accountId,
  };
  runCmd('npx wrangler deploy', resolve(ROOT_DIR, 'apps/server'), cfEnv);

  // 写入 Workers Secrets
  await putWorkerSecret(token, accountId, 'ADMIN_PATH', env.ADMIN_PATH);
  await putWorkerSecret(token, accountId, 'ADMIN_PASSWORD', env.ADMIN_PASSWORD);
  await putWorkerSecret(token, accountId, 'ADMIN_SESSION_SECRET', env.ADMIN_SESSION_SECRET);
  for (const optionalKey of [
    'RESEND_API_KEY',
    'MAIL_FROM',
    'MAIL_WEBHOOK_URL',
    'MAIL_WEBHOOK_TOKEN',
    'ADMIN_NOTIFY_EMAIL',
    'NOTIFY_WEBHOOK_URL',
    'ADMIN_AI_BASE_URL',
    'ADMIN_AI_API_KEY',
    'ADMIN_AI_MODEL',
  ]) {
    if (env[optionalKey]) {
      await putWorkerSecret(token, accountId, optionalKey, env[optionalKey]);
    }
  }
  console.info('[Workers] Secrets 已同步完毕');

  // 5. 部署 Pages（WWW_HOST）
  const pagesSubdomain = await ensurePagesProject(token, accountId);
  const releaseExe = resolve(ROOT_DIR, 'dist-release/BrickDesk.exe');
  if (existsSync(releaseExe)) {
    const dlDir = resolve(WEB_DIST_DIR, 'downloads');
    mkdirSync(dlDir, { recursive: true });
    copyFileSync(releaseExe, resolve(dlDir, 'BrickDesk.exe'));
    console.info('[Pages] 已注入最新桌面端安装包 -> dist/downloads/BrickDesk.exe');
  }
  runCmd(
    `npx wrangler pages deploy "${WEB_DIST_DIR}" --project-name=${PAGES_PROJECT_NAME} --branch=main --commit-dirty=true`,
    ROOT_DIR,
    cfEnv,
  );
  await ensurePagesCustomDomain(token, accountId, WWW_HOST);

  // 6. 配置 DNS 与裸域 301 重定向
  await ensureZoneDnsRecord(token, zoneId, {
    type: 'CNAME',
    name: WWW_HOST,
    content: pagesSubdomain,
    proxied: true,
    ttl: 1,
  });
  await ensureZoneDnsRecord(token, zoneId, {
    type: 'AAAA',
    name: ZONE_NAME,
    content: '100::',
    proxied: true,
    ttl: 1,
  });
  await ensureApexRedirectRule(token, zoneId);

  // 7. 线上全链路验证
  await verifyDeployment(env);

  console.info('');
  console.info('================ 部署完成摘要 ================');
  console.info(`主站地址：https://${WWW_HOST}`);
  console.info(`同步服务：https://${SYNC_HOST}`);
  console.info(`裸域跳转：https://${ZONE_NAME} -> 301 https://${WWW_HOST}`);
  console.info(`D1 数据库：${D1_DB_NAME} (${dbId})`);
  console.info(`管理后台：https://${SYNC_HOST}/${env.ADMIN_PATH}`);
  console.info('后台密码：已保存在本地 .env 的 ADMIN_PASSWORD 字段');
  console.info('==============================================');
}

main().catch((err) => {
  console.error('[Deploy] 部署失败：', err);
  process.exit(1);
});
