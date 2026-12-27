import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import type {
  FeedbackSubmitRequest,
  SelfHostedEmailCodeRequest,
  SelfHostedQuickKeyRequest,
  SelfHostedSyncDeltaRequest,
  SelfHostedVerifyEmailRequest,
  SyncSnapshot,
} from '@brickdesk/core';
import {
  mountAdminRoutes,
  type AdminMountEnv,
} from './admin.js';
import {
  hasEmailDeliveryConfigured,
  sendFeedbackNotification,
  sendVerificationEmail,
  type MailerEnv,
} from './mailer.js';
import type { ISyncStore, SiteConfigData } from './stores/types.js';
import {
  generateNumericCode,
  isCrawlerUserAgent,
} from './utils/crypto.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_TTL_SECONDS = 300;
const PUBLIC_CACHE_MAX_AGE = 300;
const PUBLIC_EDGE_TTL = 43200; // 12 小时边缘缓存

export interface AppRuntimeEnv extends MailerEnv, AdminMountEnv {
  CORS_ORIGIN?: string;
}

export interface CreateSyncAppOptions {
  env?: AppRuntimeEnv;
  corsOrigin?: string;
  onEmailCodeGenerated?: (email: string, code: string) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface CfCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
}

function getDefaultEdgeCache(): CfCacheLike | null {
  const cachesObj = (globalThis as unknown as { caches?: { default?: CfCacheLike } }).caches;
  return cachesObj?.default ?? null;
}

let memoryConfigCache: { data: SiteConfigData; expiresAt: number } | null = null;

async function purgePublicConfigCache(originHint?: string): Promise<void> {
  memoryConfigCache = null;
  const cache = getDefaultEdgeCache();
  if (!cache) return;
  const targets = new Set<string>(['https://sync.brickdesk.cn/v1/public/config']);
  if (originHint) {
    targets.add(`${originHint.replace(/\/+$/, '')}/v1/public/config`);
  }
  await Promise.allSettled(
    Array.from(targets).map((url) => cache.delete(new Request(url, { method: 'GET' }))),
  );
}

function resolveAllowedOrigin(
  origin: string,
  configured: string | undefined,
): string | null {
  if (!origin) return null;
  const raw = (configured ?? '*').trim();
  if (raw === '*') return origin;

  const allowList = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (allowList.includes(origin)) return origin;

  if (
    origin === 'https://www.brickdesk.cn' ||
    origin === 'https://brickdesk.cn' ||
    origin === 'tauri://localhost' ||
    origin === 'http://tauri.localhost' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:') ||
    origin.startsWith('chrome-extension://')
  ) {
    return origin;
  }
  return null;
}

export function createSyncApp(
  store: ISyncStore,
  options?: CreateSyncAppOptions,
): Hono {
  const env: AppRuntimeEnv = options?.env ?? {};
  const corsSetting = options?.corsOrigin ?? env.CORS_ORIGIN ?? '*';
  const waitUntil = options?.waitUntil;
  const app = new Hono();

  const scheduleBg = (promise: Promise<unknown>) => {
    if (waitUntil) {
      waitUntil(promise);
    } else {
      void promise.catch((err) => {
        console.error('[BrickDesk Sync BG]', err);
      });
    }
  };

  // 动态 CORS 仅作用于 /v1/* 接口
  app.use(
    '/v1/*',
    cors({
      origin: (origin) => resolveAllowedOrigin(origin, corsSetting) ?? '',
      allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-Sync-Key', 'Authorization'],
      maxAge: 86400,
    }),
  );

  // 静态根路径与 robots.txt（0 数据库读取）
  app.get('/', (c) =>
    c.json({
      ok: true,
      service: 'brickdesk-sync',
      version: '1.0.0',
    }),
  );

  app.get('/robots.txt', (c) => {
    c.header('Content-Type', 'text/plain; charset=utf-8');
    c.header(
      'Cache-Control',
      'public, max-age=86400, s-maxage=86400',
    );
    return c.body('User-agent: *\nDisallow: /\n');
  });

  // 健康检查：无 X-Sync-Key 时 0 数据库读取
  app.get('/v1/health', async (c) => {
    const syncKey = c.req.header('X-Sync-Key')?.trim();
    if (syncKey && !(await store.validateSyncKey(syncKey))) {
      return c.json({ ok: false, message: 'Sync Key 无效' }, 401);
    }
    return c.json({
      ok: true,
      service: 'brickdesk-sync',
      serverTime: new Date().toISOString(),
    });
  });

  // 公开站点配置：优先命中边缘缓存（12 小时），避免爬虫和频繁访问读取数据库
  app.get('/v1/public/config', async (c) => {
    const cacheKey = new Request(c.req.url, { method: 'GET' });
    const edgeCache = getDefaultEdgeCache();

    if (edgeCache) {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        return hit;
      }
    } else if (memoryConfigCache && Date.now() < memoryConfigCache.expiresAt) {
      return c.json(memoryConfigCache.data, 200, {
        'Cache-Control': `public, max-age=${PUBLIC_CACHE_MAX_AGE}, s-maxage=${PUBLIC_EDGE_TTL}, stale-while-revalidate=3600`,
        'Cloudflare-CDN-Cache-Control': `max-age=${PUBLIC_EDGE_TTL}, stale-while-revalidate=3600`,
      });
    }

    const cfg = await store.getSiteConfig();
    const response = c.json(cfg, 200, {
      'Cache-Control': `public, max-age=${PUBLIC_CACHE_MAX_AGE}, s-maxage=${PUBLIC_EDGE_TTL}, stale-while-revalidate=3600`,
      'Cloudflare-CDN-Cache-Control': `max-age=${PUBLIC_EDGE_TTL}, stale-while-revalidate=3600`,
    });

    if (edgeCache) {
      scheduleBg(edgeCache.put(cacheKey, response.clone()));
    } else {
      memoryConfigCache = {
        data: cfg,
        expiresAt: Date.now() + PUBLIC_EDGE_TTL * 1000,
      };
    }

    return response;
  });

  // 写接口爬虫拦截中间件（保护数据库写入配额）
  const blockCrawlerOnWrite: MiddlewareHandler = async (c, next) => {
    if (isCrawlerUserAgent(c.req.header('User-Agent'))) {
      return c.json({ ok: false, message: 'Forbidden' }, 403);
    }
    await next();
  };

  app.use('/v1/auth/*', blockCrawlerOnWrite);
  app.use('/v1/sync/*', blockCrawlerOnWrite);
  app.use('/v1/feedback', blockCrawlerOnWrite);

  // 一键生成专属 Sync Key（无需依赖邮箱网关）
  app.post('/v1/auth/quick-key', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as SelfHostedQuickKeyRequest;
    const label = body.label?.trim() || (body.deviceId ? `设备 ${body.deviceId.slice(0, 8)}` : undefined);
    const created = await store.createQuickAccount(label);
    return c.json({
      ok: true,
      syncKey: created.syncKey,
      message: '已生成专属同步密钥，请妥善保存以便在其他设备复用',
    });
  });

  app.post('/v1/auth/email-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<SelfHostedEmailCodeRequest>;
    const email = (body.email ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      return c.json({ ok: false, message: '邮箱格式不正确' }, 400);
    }

    const runtimeCfg = await store.getRuntimeIntegrations();
    const effectiveMailEnv: MailerEnv = {
      RESEND_API_KEY: runtimeCfg.resendApiKey || env.RESEND_API_KEY,
      MAIL_FROM: runtimeCfg.mailFrom || env.MAIL_FROM,
      MAIL_WEBHOOK_URL: runtimeCfg.mailWebhookUrl || env.MAIL_WEBHOOK_URL,
      MAIL_WEBHOOK_TOKEN: runtimeCfg.mailWebhookToken || env.MAIL_WEBHOOK_TOKEN,
      ADMIN_NOTIFY_EMAIL: runtimeCfg.adminNotifyEmail || env.ADMIN_NOTIFY_EMAIL,
      NOTIFY_WEBHOOK_URL: runtimeCfg.notifyWebhookUrl || env.NOTIFY_WEBHOOK_URL,
    };

    const emailConfigured = hasEmailDeliveryConfigured(effectiveMailEnv);
    if (!emailConfigured && !options?.onEmailCodeGenerated && store.driver === 'd1') {
      return c.json(
        {
          ok: false,
          message: '当前暂未启用邮件验证码通道，请直接使用「一键生成专属密钥」',
        },
        503,
      );
    }

    const code = generateNumericCode(6);
    await store.createOrUpdateEmailCode(email, code, CODE_TTL_SECONDS);
    options?.onEmailCodeGenerated?.(email, code);

    const delivery = await sendVerificationEmail(
      {
        email,
        code,
        expiresInSeconds: CODE_TTL_SECONDS,
      },
      effectiveMailEnv,
    );

    return c.json({
      ok: true,
      message: delivery.delivered
        ? '验证码已发送，请查收邮箱'
        : '验证码已生成（未配置邮件网关，请查看服务端日志或使用一键生成密钥）',
      expiresInSeconds: CODE_TTL_SECONDS,
    });
  });

  app.post('/v1/auth/verify-email', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<SelfHostedVerifyEmailRequest>;
    const email = (body.email ?? '').trim().toLowerCase();
    const code = (body.code ?? '').trim();

    if (!EMAIL_RE.test(email) || !code) {
      return c.json({ ok: false, message: '邮箱或验证码不能为空' }, 400);
    }

    const result = await store.verifyEmailCodeAndIssueSyncKey(email, code);
    if (!result.ok) {
      return c.json({ ok: false, message: result.message }, 401);
    }

    return c.json({
      ok: true,
      syncKey: result.syncKey,
      message: '验证成功',
    });
  });

  app.post('/v1/sync/delta', async (c) => {
    const syncKey = c.req.header('X-Sync-Key')?.trim() ?? '';
    if (!(await store.validateSyncKey(syncKey))) {
      return c.json({ ok: false, message: 'Sync Key 无效或未提供' }, 401);
    }

    const body = (await c.req.json().catch(() => null)) as SelfHostedSyncDeltaRequest | null;
    if (!body || !Array.isArray(body.pages) || !Array.isArray(body.blocks)) {
      return c.json({ ok: false, message: '同步请求格式无效' }, 400);
    }

    const response = await store.applyDelta(syncKey, body);
    return c.json(response);
  });

  app.get('/v1/sync/snapshot', async (c) => {
    const syncKey = c.req.header('X-Sync-Key')?.trim() ?? '';
    if (!(await store.validateSyncKey(syncKey))) {
      return c.json({ ok: false, message: 'Sync Key 无效或未提供' }, 401);
    }

    const snapshot = await store.getFullSnapshot(syncKey);
    if (!snapshot) {
      return c.json({ ok: false, message: '暂无云端快照' }, 404);
    }
    return c.json(snapshot);
  });

  app.put('/v1/sync/snapshot', async (c) => {
    const syncKey = c.req.header('X-Sync-Key')?.trim() ?? '';
    if (!(await store.validateSyncKey(syncKey))) {
      return c.json({ ok: false, message: 'Sync Key 无效或未提供' }, 401);
    }

    const snapshot = (await c.req.json().catch(() => null)) as SyncSnapshot | null;
    if (
      !snapshot ||
      !Array.isArray(snapshot.pages) ||
      !Array.isArray(snapshot.blocks)
    ) {
      return c.json({ ok: false, message: '快照数据格式无效' }, 400);
    }

    await store.replaceFullSnapshot(syncKey, snapshot);
    return c.json({ ok: true, serverTime: new Date().toISOString() });
  });

  // 用户留言反馈提交
  app.post('/v1/feedback', async (c) => {
    const body = (await c.req.json().catch(() => null)) as FeedbackSubmitRequest | null;
    const content = body?.content?.trim() ?? '';
    if (!content || content.length < 2) {
      return c.json({ ok: false, message: '请填写具体的反馈或建议内容' }, 400);
    }

    const record = await store.createFeedback({
      name: body?.name,
      contact: body?.contact,
      category: body?.category,
      content,
      pageUrl: body?.pageUrl,
    });

    scheduleBg(
      store.getRuntimeIntegrations().then((runtimeCfg) =>
        sendFeedbackNotification(record, {
          RESEND_API_KEY: runtimeCfg.resendApiKey || env.RESEND_API_KEY,
          MAIL_FROM: runtimeCfg.mailFrom || env.MAIL_FROM,
          MAIL_WEBHOOK_URL: runtimeCfg.mailWebhookUrl || env.MAIL_WEBHOOK_URL,
          MAIL_WEBHOOK_TOKEN: runtimeCfg.mailWebhookToken || env.MAIL_WEBHOOK_TOKEN,
          ADMIN_NOTIFY_EMAIL: runtimeCfg.adminNotifyEmail || env.ADMIN_NOTIFY_EMAIL,
          NOTIFY_WEBHOOK_URL: runtimeCfg.notifyWebhookUrl || env.NOTIFY_WEBHOOK_URL,
        }),
      ),
    );

    return c.json({
      ok: true,
      id: record.id,
      message: '感谢反馈，我们已收到你的建议',
    });
  });

  // 挂载高熵随机路径管理后台
  mountAdminRoutes(app, {
    store,
    env,
    onPublicConfigUpdated: async () => {
      await purgePublicConfigCache(new URL(cOriginFallback(app)).origin).catch(
        () => undefined,
      );
      await purgePublicConfigCache();
    },
  });

  return app;
}

function cOriginFallback(_app: Hono): string {
  return 'https://sync.brickdesk.cn';
}
