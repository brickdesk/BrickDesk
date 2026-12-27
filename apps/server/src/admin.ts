import type { Context, Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import {
  hasEmailDeliveryConfigured,
  sendFeedbackNotification,
  type MailerEnv,
} from './mailer.js';
import type {
  FeedbackStatus,
  ISyncStore,
  RuntimeIntegrationsConfig,
  SiteConfigData,
} from './stores/types.js';
import { maskSyncKey } from './stores/types.js';
import {
  signSessionToken,
  timingSafeEqual,
  verifySessionToken,
} from './utils/crypto.js';

export interface WorkersAIBindingLike {
  run(
    model: string,
    inputs: {
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      max_tokens?: number;
      temperature?: number;
    },
  ): Promise<{ response?: string } | string>;
}

export interface AdminMountEnv extends MailerEnv {
  ADMIN_PATH?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  ADMIN_AI_BASE_URL?: string;
  ADMIN_AI_API_KEY?: string;
  ADMIN_AI_MODEL?: string;
  AI?: WorkersAIBindingLike;
}

export interface MountAdminOptions {
  store: ISyncStore;
  env: AdminMountEnv;
  onPublicConfigUpdated: () => Promise<void> | void;
}

const SESSION_COOKIE_NAME = 'bd_admin_session';

const FAVICON_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0%" stop-color="#6366F1"/><stop offset="100%" stop-color="#4338CA"/>' +
      '</linearGradient></defs>' +
      '<rect width="64" height="64" rx="15" fill="url(#g)"/>' +
      '<rect x="13" y="13" width="17" height="17" rx="4.5" fill="#FFFFFF"/>' +
      '<rect x="34" y="13" width="17" height="17" rx="4.5" fill="#C7D2FE"/>' +
      '<rect x="13" y="34" width="17" height="17" rx="4.5" fill="#C7D2FE"/>' +
      '<rect x="34" y="34" width="17" height="17" rx="4.5" fill="#FFFFFF"/>' +
      '</svg>',
  );

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" width="28" height="28" style="flex-shrink:0;">
  <defs><linearGradient id="bdAdminGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#6366F1"/><stop offset="100%" stop-color="#4338CA"/></linearGradient></defs>
  <rect width="64" height="64" rx="15" fill="url(#bdAdminGrad)"/>
  <rect x="13" y="13" width="17" height="17" rx="4.5" fill="#FFFFFF"/>
  <rect x="34" y="13" width="17" height="17" rx="4.5" fill="#C7D2FE"/>
  <rect x="13" y="34" width="17" height="17" rx="4.5" fill="#C7D2FE"/>
  <rect x="34" y="34" width="17" height="17" rx="4.5" fill="#FFFFFF"/>
</svg>`;

function applyNoIndexHeaders(c: { header: (k: string, v: string) => void }): void {
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  c.header('Pragma', 'no-cache');
}

function maskSecret(val: string | undefined | null): string {
  const s = (val ?? '').trim();
  if (!s) return '';
  if (s.length <= 6) return '******';
  return `${s.slice(0, 3)}****${s.slice(-4)}`;
}

async function resolveEffectiveEnv(
  store: ISyncStore,
  env: AdminMountEnv,
): Promise<{ effective: AdminMountEnv; stored: RuntimeIntegrationsConfig }> {
  const stored = await store.getRuntimeIntegrations();
  return {
    stored,
    effective: {
      ...env,
      RESEND_API_KEY: stored.resendApiKey || env.RESEND_API_KEY,
      MAIL_FROM: stored.mailFrom || env.MAIL_FROM,
      ADMIN_NOTIFY_EMAIL: stored.adminNotifyEmail || env.ADMIN_NOTIFY_EMAIL,
      MAIL_WEBHOOK_URL: stored.mailWebhookUrl || env.MAIL_WEBHOOK_URL,
      MAIL_WEBHOOK_TOKEN: stored.mailWebhookToken || env.MAIL_WEBHOOK_TOKEN,
      NOTIFY_WEBHOOK_URL: stored.notifyWebhookUrl || env.NOTIFY_WEBHOOK_URL,
      ADMIN_AI_BASE_URL: stored.adminAiBaseUrl || env.ADMIN_AI_BASE_URL,
      ADMIN_AI_API_KEY: stored.adminAiApiKey || env.ADMIN_AI_API_KEY,
      ADMIN_AI_MODEL: stored.adminAiModel || env.ADMIN_AI_MODEL,
    },
  };
}

function renderAdminHtml(adminPath: string, driver: 'd1' | 'sqlite'): string {
  const safeBase = JSON.stringify(`/${adminPath}`);
  const driverLabel = driver === 'd1' ? '云端存储' : '本地存储';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  <title>BrickDesk 拼格 — 运营管理控制台</title>
  <script>
    (function () {
      try {
        var mode = localStorage.getItem('brickdesk_theme_mode') || 'system';
        var isLight =
          mode === 'light' ||
          (mode === 'system' &&
            window.matchMedia &&
            window.matchMedia('(prefers-color-scheme: light)').matches);
        document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
      } catch (e) {}
    })();
  </script>
  <style>
    :root, [data-theme='dark'] {
      --solo-bg: #0b0c0e;
      --solo-surface: #121418;
      --solo-surface-elevated: #171a20;
      --solo-surface-hover: #1d2129;
      --solo-border: #232730;
      --solo-border-strong: #323846;
      --solo-text: #f3f4f6;
      --solo-text-muted: #9ca3af;
      --solo-text-subtle: #6b7280;
      --solo-accent: #5e6ad2;
      --solo-accent-soft: rgba(94, 106, 210, 0.16);
      --solo-danger: #ef4444;
      --solo-danger-soft: rgba(239, 68, 68, 0.14);
      --solo-warning: #f59e0b;
      --solo-warning-soft: rgba(245, 158, 11, 0.14);
      --solo-success: #10b981;
      --solo-success-soft: rgba(16, 185, 129, 0.14);
      --solo-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      color-scheme: dark;
    }
    [data-theme='light'] {
      --solo-bg: #f7f8fa;
      --solo-surface: #ffffff;
      --solo-surface-elevated: #fcfcfd;
      --solo-surface-hover: #f1f3f6;
      --solo-border: #e5e7eb;
      --solo-border-strong: #d1d5db;
      --solo-text: #111827;
      --solo-text-muted: #4b5563;
      --solo-text-subtle: #6b7280;
      --solo-accent: #4f46e5;
      --solo-accent-soft: rgba(79, 70, 229, 0.1);
      --solo-danger: #dc2626;
      --solo-danger-soft: rgba(220, 38, 38, 0.1);
      --solo-warning: #d97706;
      --solo-warning-soft: rgba(217, 119, 6, 0.1);
      --solo-success: #059669;
      --solo-success-soft: rgba(5, 150, 105, 0.1);
      --solo-shadow: 0 12px 30px rgba(15, 23, 42, 0.1);
      color-scheme: light;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
      font-variant-numeric: tabular-nums;
      background: var(--solo-bg);
      color: var(--solo-text);
      font-size: 13.5px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 16px 48px; }
    .card {
      background: var(--solo-surface);
      border: 1px solid var(--solo-border);
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 16px;
    }
    .login-box { max-width: 390px; margin: 11vh auto; }
    .brand { display: flex; align-items: center; gap: 10px; }
    h1 { font-size: 16px; font-weight: 600; margin: 0; letter-spacing: -0.01em; }
    h2 { font-size: 14.5px; font-weight: 600; margin: 0 0 12px; }
    .muted { color: var(--solo-text-muted); font-size: 12px; }
    .subtle { color: var(--solo-text-subtle); font-size: 11.5px; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .between { justify-content: space-between; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .stat {
      background: var(--solo-surface);
      border: 1px solid var(--solo-border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .stat .val { font-size: 22px; font-weight: 700; margin-top: 4px; color: var(--solo-text); }
    .tabs {
      display: flex; gap: 6px; margin-bottom: 16px;
      background: var(--solo-surface); border: 1px solid var(--solo-border);
      border-radius: 12px; padding: 5px; flex-wrap: wrap;
    }
    button {
      cursor: pointer; border-radius: 8px; border: 1px solid var(--solo-border);
      background: var(--solo-surface-elevated); color: var(--solo-text);
      padding: 7px 13px; font-size: 12.5px; font-family: inherit;
      transition: all .14s ease;
    }
    button:hover { border-color: var(--solo-border-strong); background: var(--solo-surface-hover); }
    button.primary { background: var(--solo-accent); border-color: var(--solo-accent); color: #fff; font-weight: 500; }
    button.primary:hover { opacity: 0.92; background: var(--solo-accent); }
    button.danger { color: var(--solo-danger); border-color: var(--solo-danger-soft); background: var(--solo-danger-soft); }
    button.tab { border-color: transparent; background: transparent; color: var(--solo-text-muted); font-weight: 500; }
    button.tab:hover { color: var(--solo-text); background: var(--solo-surface-hover); }
    button.tab.active { background: var(--solo-accent-soft); color: var(--solo-accent); }
    input, textarea, select {
      width: 100%; background: var(--solo-bg); color: var(--solo-text);
      border: 1px solid var(--solo-border); border-radius: 8px;
      padding: 8px 10px; font-size: 13px; font-family: inherit; outline: none;
      transition: border-color .14s ease, box-shadow .14s ease, background-color .14s ease;
    }
    select {
      appearance: none; -webkit-appearance: none; padding-right: 32px; cursor: pointer;
      background-color: var(--solo-surface-elevated);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%238b92a5' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      background-repeat: no-repeat; background-position: right 10px center; background-size: 14px;
    }
    select:hover { border-color: var(--solo-border-strong); background-color: var(--solo-surface-hover); }
    select option { background: var(--solo-surface-elevated); color: var(--solo-text); }
    input:focus, textarea:focus, select:focus {
      border-color: var(--solo-accent); box-shadow: 0 0 0 2px var(--solo-accent-soft);
    }
    label { display: block; font-size: 12px; color: var(--solo-text-muted); margin-bottom: 5px; font-weight: 500; }
    .field { margin-bottom: 12px; }
    .divider { border-top: 1px solid var(--solo-border); margin: 16px 0; padding-top: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 10px 10px; border-bottom: 1px solid var(--solo-border); vertical-align: top; }
    th { color: var(--solo-text-subtle); font-weight: 600; font-size: 12px; }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 99px; font-size: 11px;
      font-weight: 500; border: 1px solid var(--solo-border); color: var(--solo-text-muted);
    }
    .badge.new { color: var(--solo-warning); border-color: transparent; background: var(--solo-warning-soft); }
    .badge.resolved { color: var(--solo-success); border-color: transparent; background: var(--solo-success-soft); }
    .hidden { display: none !important; }
    .toast {
      position: fixed; right: 20px; bottom: 20px;
      background: var(--solo-surface-elevated); border: 1px solid var(--solo-accent);
      color: var(--solo-text); padding: 10px 14px; border-radius: 10px;
      font-size: 13px; box-shadow: var(--solo-shadow); z-index: 99;
    }
    pre {
      background: var(--solo-bg); border: 1px solid var(--solo-border); border-radius: 10px;
      padding: 12px; white-space: pre-wrap; word-break: break-word; font-size: 12.5px;
      font-family: inherit; max-height: 360px; overflow: auto;
    }
    .theme-btn { display: inline-flex; align-items: center; gap: 5px; }
  </style>
</head>
<body>
  <div id="loginView" class="wrap login-box hidden">
    <div class="card">
      <div class="row between" style="margin-bottom:14px;">
        <div class="brand">
          ${LOGO_SVG}
          <div>
            <h1>BrickDesk 拼格</h1>
            <div class="subtle">运营管理控制台</div>
          </div>
        </div>
        <button id="loginThemeBtn" class="theme-btn" type="button"></button>
      </div>
      <div class="field">
        <label for="pw">管理员密码</label>
        <input id="pw" type="password" placeholder="输入管理员密码" autocomplete="current-password" />
      </div>
      <button id="loginBtn" class="primary" style="width:100%;">安全登录</button>
      <p id="loginErr" class="subtle" style="color:var(--solo-danger);margin-top:10px;min-height:16px;"></p>
    </div>
  </div>

  <div id="appView" class="wrap hidden">
    <div class="row between" style="margin-bottom:16px;">
      <div class="brand">
        ${LOGO_SVG}
        <div>
          <h1>BrickDesk 拼格 · 运营控制台</h1>
          <div class="subtle">状态：已连接（<span id="driverTag">${driverLabel}</span>）· 配置保存后自动刷新</div>
        </div>
      </div>
      <div class="row">
        <button id="themeBtn" class="theme-btn" type="button"></button>
        <button id="refreshAllBtn" type="button">刷新数据</button>
        <button id="logoutBtn" type="button">退出登录</button>
      </div>
    </div>

    <div class="grid" id="statsGrid"></div>

    <div class="tabs">
      <button class="tab active" data-tab="accounts" type="button">同步账号</button>
      <button class="tab" data-tab="config" type="button">SEO / 公告 / 社群</button>
      <button class="tab" data-tab="feedback" type="button">用户留言</button>
      <button class="tab" data-tab="notify" type="button">邮件与通知设置</button>
      <button class="tab" data-tab="ai" type="button">AI 运营助手</button>
    </div>

    <section id="tab-accounts" class="card">
      <div class="row between" style="margin-bottom:12px;">
        <h2 style="margin:0;">同步密钥账号管理</h2>
        <div class="row">
          <input id="newAcctLabel" placeholder="备注名称（可选）" style="width:200px;" />
          <button id="createAcctBtn" class="primary" type="button">签发新密钥</button>
        </div>
      </div>
      <div id="createdKeyBox" class="hidden" style="margin-bottom:12px;padding:10px 12px;border:1px solid var(--solo-success);background:var(--solo-success-soft);border-radius:10px;">
        <div class="muted" style="color:var(--solo-success);font-weight:500;">新密钥已签发（请立即复制保存）：</div>
        <div id="createdKeyVal" style="margin-top:4px;word-break:break-all;font-weight:600;"></div>
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead><tr><th>密钥摘要</th><th>邮箱 / 备注</th><th>页面数</th><th>区块数</th><th>最后同步</th><th>操作</th></tr></thead>
          <tbody id="accountsBody"></tbody>
        </table>
      </div>
    </section>

    <section id="tab-config" class="card hidden">
      <h2>全局 SEO、公告横幅与交流群设置</h2>
      <div class="field"><label>SEO 标题</label><input id="cfgTitle" /></div>
      <div class="field"><label>SEO 描述</label><textarea id="cfgDesc" rows="2"></textarea></div>
      <div class="field"><label>SEO 关键词（逗号分隔）</label><input id="cfgKw" /></div>
      <div class="field"><label>顶部公告横幅（留空不展示）</label><input id="cfgAnn" placeholder="例如：数据默认保存在本机，点左下角「同步与设置」一键生成专属密钥，可防丢并多端自动同步。" /></div>
      <div class="divider">
        <h2>社区交流群（展示在前端「反馈与交流群」弹窗）</h2>
        <div class="grid-2">
          <div class="field"><label>Telegram 电报群链接</label><input id="cfgTg" placeholder="https://t.me/your_group" /></div>
          <div class="field"><label>QQ 群号 / 加群链接</label><input id="cfgQq" placeholder="123456789 或 https://qm.qq.com/..." /></div>
          <div class="field"><label>微信群说明 / 拉群微信号</label><input id="cfgWx" placeholder="添加微信 xxx 备注 BrickDesk 拉你进群" /></div>
          <div class="field"><label>微信群二维码图片 URL（可选）</label><input id="cfgWxQr" placeholder="https://.../wechat-qr.png" /></div>
        </div>
      </div>
      <div class="field"><label>统计分析代码（百度统计 / GA / 自定义 script 标签）</label><textarea id="cfgAnalytics" rows="4" placeholder="<script>...</script>"></textarea></div>
      <button id="saveCfgBtn" class="primary" type="button">保存并刷新缓存</button>
    </section>

    <section id="tab-feedback" class="card hidden">
      <div class="row between" style="margin-bottom:12px;">
        <h2 style="margin:0;">用户留言与建议</h2>
        <select id="fbFilter" style="width:140px;">
          <option value="">全部状态</option>
          <option value="new">待处理</option>
          <option value="read">已读</option>
          <option value="resolved">已解决</option>
        </select>
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead><tr><th>状态</th><th>用户 / 联系</th><th>类型 / 内容</th><th>操作</th></tr></thead>
          <tbody id="feedbackBody"></tbody>
        </table>
      </div>
    </section>

    <section id="tab-notify" class="card hidden">
      <h2>邮件、群通知与 AI 通道配置</h2>
      <p class="muted" style="margin-top:-6px;margin-bottom:14px;">直接在此填写并保存即可实时生效（密钥字段留空保存会保留原值，不会覆盖）。</p>
      <div class="grid" id="integrationsGrid"></div>

      <div class="divider">
        <h2>Resend 邮件服务（验证码与新留言提醒）</h2>
        <div class="grid-2">
          <div class="field">
            <label>Resend API Key <span id="hintResend" class="subtle"></span></label>
            <input id="ntResendKey" type="password" placeholder="re_...（留空保持原值）" autocomplete="off" />
          </div>
          <div class="field">
            <label>发件人地址（MAIL_FROM）</label>
            <input id="ntMailFrom" placeholder="BrickDesk <noreply@brickdesk.cn>" />
          </div>
          <div class="field">
            <label>管理员提醒收件邮箱（ADMIN_NOTIFY_EMAIL）</label>
            <input id="ntAdminEmail" placeholder="you@example.com" />
          </div>
          <div class="field">
            <label>群机器人通知 Webhook（飞书 / 钉钉 / 企微）</label>
            <input id="ntNotifyWebhook" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..." />
          </div>
        </div>
      </div>

      <div class="divider">
        <h2>自定义邮件 Webhook（可选，替代 Resend）</h2>
        <div class="grid-2">
          <div class="field">
            <label>邮件网关 URL（MAIL_WEBHOOK_URL）</label>
            <input id="ntMailWebhookUrl" placeholder="https://your-mailer.example.com/send" />
          </div>
          <div class="field">
            <label>邮件网关 Token <span id="hintMailToken" class="subtle"></span></label>
            <input id="ntMailWebhookToken" type="password" placeholder="Bearer Token（留空保持原值）" autocomplete="off" />
          </div>
        </div>
      </div>

      <div class="divider">
        <h2>自定义 AI 接口（可选，覆盖默认助手）</h2>
        <div class="grid-2">
          <div class="field">
            <label>OpenAI 兼容 Base URL</label>
            <input id="ntAiBaseUrl" placeholder="https://api.siliconflow.cn/v1" />
          </div>
          <div class="field">
            <label>AI API Key <span id="hintAiKey" class="subtle"></span></label>
            <input id="ntAiApiKey" type="password" placeholder="sk-...（留空保持原值）" autocomplete="off" />
          </div>
          <div class="field">
            <label>模型名称</label>
            <input id="ntAiModel" placeholder="Qwen/Qwen2.5-7B-Instruct" />
          </div>
        </div>
      </div>

      <div class="row" style="margin-top:8px;">
        <button id="saveNotifyBtn" class="primary" type="button">保存通知与 AI 配置</button>
        <button id="testNotifyBtn" type="button">发送测试留言通知</button>
      </div>
    </section>

    <section id="tab-ai" class="card hidden">
      <h2>AI 运营助手</h2>
      <div class="field">
        <label>生成场景</label>
        <select id="aiMode">
          <option value="seo_optimize">SEO 元数据优化建议</option>
          <option value="release_note">版本更新公告撰写</option>
          <option value="feedback_reply">用户留言回复话术</option>
        </select>
      </div>
      <div class="field">
        <label>输入要点或用户原话</label>
        <textarea id="aiPrompt" rows="4" placeholder="输入关键词、本次更新内容或客户反馈原文..."></textarea>
      </div>
      <button id="aiRunBtn" class="primary" type="button">立即生成</button>
      <pre id="aiResult" class="hidden" style="margin-top:12px;"></pre>
    </section>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script>
    const BASE = ${safeBase};
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

    const THEME_KEY = 'brickdesk_theme_mode';
    const THEME_LABELS = { system: '跟随系统', light: '浅色', dark: '暗黑' };
    function applyTheme(mode) {
      const isLight = mode === 'light' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
      document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
      const label = '主题：' + (THEME_LABELS[mode] || '跟随系统');
      if ($('themeBtn')) $('themeBtn').textContent = label;
      if ($('loginThemeBtn')) $('loginThemeBtn').textContent = label;
    }
    function cycleTheme() {
      const order = ['system', 'light', 'dark'];
      const cur = localStorage.getItem(THEME_KEY) || 'system';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    }
    applyTheme(localStorage.getItem(THEME_KEY) || 'system');
    $('themeBtn').addEventListener('click', cycleTheme);
    $('loginThemeBtn').addEventListener('click', cycleTheme);
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
        if ((localStorage.getItem(THEME_KEY) || 'system') === 'system') applyTheme('system');
      });
    }

    function toast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(window.__t);
      window.__t = setTimeout(() => el.classList.add('hidden'), 3000);
    }
    async function api(path, opts = {}) {
      const res = await fetch(BASE + path, {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || ('HTTP ' + res.status));
      return data;
    }

    async function loadAll() {
      const ov = await api('/api/overview');
      $('driverTag').textContent = ov.driver === 'd1' ? '云端存储' : '本地存储';
      $('statsGrid').innerHTML = [
        ['同步账号', ov.stats.accountCount],
        ['页面总量', ov.stats.pageCount],
        ['活跃区块', ov.stats.blockCount],
        ['待处理留言', ov.stats.feedbackNew + ' / ' + ov.stats.feedbackTotal],
      ].map(([k, v]) => '<div class="stat"><div class="muted">' + esc(k) + '</div><div class="val">' + esc(v) + '</div></div>').join('');

      const accts = await api('/api/accounts');
      $('accountsBody').innerHTML = (accts.items || []).map(a =>
        '<tr>' +
          '<td>' + esc(a.maskedKey) + '</td>' +
          '<td>' + esc(a.email || a.label || '匿名设备') + '</td>' +
          '<td>' + esc(a.pageCount) + '</td>' +
          '<td>' + esc(a.blockCount) + '</td>' +
          '<td class="muted">' + esc(a.lastSyncAt ? new Date(a.lastSyncAt).toLocaleString('zh-CN') : '未同步') + '</td>' +
          '<td><button class="danger" onclick="revokeAcct(' + JSON.stringify(a.syncKey) + ')">吊销</button></td>' +
        '</tr>'
      ).join('') || '<tr><td colspan="6" class="muted">暂无同步账号</td></tr>';

      const cfg = await api('/api/config');
      $('cfgTitle').value = cfg.seoTitle || '';
      $('cfgDesc').value = cfg.seoDescription || '';
      $('cfgKw').value = cfg.seoKeywords || '';
      $('cfgAnn').value = cfg.announcement || '';
      $('cfgTg').value = cfg.telegramUrl || '';
      $('cfgWx').value = cfg.wechatGroupInfo || '';
      $('cfgWxQr').value = cfg.wechatQrUrl || '';
      $('cfgQq').value = cfg.qqGroupInfo || '';
      $('cfgAnalytics').value = cfg.analyticsHeadHtml || '';

      const ig = ov.integrations || {};
      $('integrationsGrid').innerHTML = [
        ['邮件发送通道', ig.emailDelivery ? '已就绪' : '未配置', ig.emailDelivery ? 'resolved' : 'new'],
        ['新留言邮件提醒', ig.adminEmailNotify ? '已就绪' : '未配置', ig.adminEmailNotify ? 'resolved' : 'new'],
        ['群机器人 Webhook', ig.webhookNotify ? '已就绪' : '未配置', ig.webhookNotify ? 'resolved' : 'new'],
        ['AI 运营助手', ig.aiMode === 'workers-ai' ? '内置 AI 已就绪' : (ig.aiMode === 'openai-compat' ? '外部 AI 已配置' : '未配置'), ig.aiMode === 'none' ? 'new' : 'resolved'],
      ].map(([k, v, cls]) => '<div class="stat"><div class="muted">' + esc(k) + '</div><div style="margin-top:6px;"><span class="badge ' + cls + '">' + esc(v) + '</span></div></div>').join('');

      const nt = await api('/api/notify/config');
      $('ntMailFrom').value = nt.mailFrom || '';
      $('ntAdminEmail').value = nt.adminNotifyEmail || '';
      $('ntMailWebhookUrl').value = nt.mailWebhookUrl || '';
      $('ntNotifyWebhook').value = nt.notifyWebhookUrl || '';
      $('ntAiBaseUrl').value = nt.adminAiBaseUrl || '';
      $('ntAiModel').value = nt.adminAiModel || '';
      $('ntResendKey').value = '';
      $('ntMailWebhookToken').value = '';
      $('ntAiApiKey').value = '';
      $('hintResend').textContent = nt.resendApiKeyMasked ? '（当前已配：' + nt.resendApiKeyMasked + '）' : '（未配置）';
      $('hintMailToken').textContent = nt.mailWebhookTokenMasked ? '（当前已配：' + nt.mailWebhookTokenMasked + '）' : '（未配置）';
      $('hintAiKey').textContent = nt.adminAiApiKeyMasked ? '（当前已配：' + nt.adminAiApiKeyMasked + '）' : '（未配置）';

      await loadFeedback();
    }

    async function loadFeedback() {
      const st = $('fbFilter').value;
      const res = await api('/api/feedback' + (st ? '?status=' + encodeURIComponent(st) : ''));
      $('feedbackBody').innerHTML = (res.items || []).map(f =>
        '<tr>' +
          '<td><span class="badge ' + esc(f.status) + '">' + esc(f.status === 'new' ? '待处理' : f.status === 'resolved' ? '已解决' : '已读') + '</span></td>' +
          '<td><div>' + esc(f.name || '匿名') + '</div><div class="muted">' + esc(f.contact || '-') + '</div></td>' +
          '<td><div class="subtle">[' + esc(f.category) + '] ' + esc(new Date(f.createdAt).toLocaleString('zh-CN')) + '</div><div style="white-space:pre-wrap;margin-top:3px;">' + esc(f.content) + '</div></td>' +
          '<td><div class="row">' +
            '<button onclick="setFbStatus(' + JSON.stringify(f.id) + ',\\'read\\')">已读</button>' +
            '<button onclick="setFbStatus(' + JSON.stringify(f.id) + ',\\'resolved\\')">已解决</button>' +
            '<button class="danger" onclick="delFb(' + JSON.stringify(f.id) + ')">删除</button>' +
          '</div></td>' +
        '</tr>'
      ).join('') || '<tr><td colspan="4" class="muted">暂无留言</td></tr>';
    }

    window.revokeAcct = async (key) => {
      if (!confirm('确认吊销并删除该账号的全部同步数据？')) return;
      try {
        await api('/api/accounts/' + encodeURIComponent(key), { method: 'DELETE' });
        toast('已吊销账号');
        await loadAll();
      } catch (e) { toast(e.message); }
    };
    window.setFbStatus = async (id, status) => {
      try {
        await api('/api/feedback/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status }) });
        toast('已更新状态');
        await loadAll();
      } catch (e) { toast(e.message); }
    };
    window.delFb = async (id) => {
      if (!confirm('确认删除该条留言？')) return;
      try {
        await api('/api/feedback/' + encodeURIComponent(id), { method: 'DELETE' });
        toast('已删除留言');
        await loadAll();
      } catch (e) { toast(e.message); }
    };

    document.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        ['accounts','config','feedback','notify','ai'].forEach(t => {
          $('tab-' + t).classList.toggle('hidden', t !== btn.dataset.tab);
        });
      });
    });

    $('loginBtn').addEventListener('click', async () => {
      $('loginErr').textContent = '';
      try {
        await api('/api/login', { method: 'POST', body: JSON.stringify({ password: $('pw').value }) });
        $('loginView').classList.add('hidden');
        $('appView').classList.remove('hidden');
        await loadAll();
      } catch (e) {
        $('loginErr').textContent = e.message;
      }
    });
    $('pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('loginBtn').click(); });
    $('logoutBtn').addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST' });
      location.reload();
    });
    $('refreshAllBtn').addEventListener('click', () => loadAll().then(() => toast('已刷新')));
    $('createAcctBtn').addEventListener('click', async () => {
      try {
        const res = await api('/api/accounts', { method: 'POST', body: JSON.stringify({ label: $('newAcctLabel').value }) });
        $('createdKeyVal').textContent = res.syncKey;
        $('createdKeyBox').classList.remove('hidden');
        $('newAcctLabel').value = '';
        await loadAll();
      } catch (e) { toast(e.message); }
    });
    $('saveCfgBtn').addEventListener('click', async () => {
      try {
        await api('/api/config', {
          method: 'PUT',
          body: JSON.stringify({
            seoTitle: $('cfgTitle').value,
            seoDescription: $('cfgDesc').value,
            seoKeywords: $('cfgKw').value,
            announcement: $('cfgAnn').value,
            telegramUrl: $('cfgTg').value,
            wechatGroupInfo: $('cfgWx').value,
            wechatQrUrl: $('cfgWxQr').value,
            qqGroupInfo: $('cfgQq').value,
            analyticsHeadHtml: $('cfgAnalytics').value,
          }),
        });
        toast('配置已保存并刷新缓存');
      } catch (e) { toast(e.message); }
    });
    $('saveNotifyBtn').addEventListener('click', async () => {
      try {
        const payload = {
          mailFrom: $('ntMailFrom').value,
          adminNotifyEmail: $('ntAdminEmail').value,
          mailWebhookUrl: $('ntMailWebhookUrl').value,
          notifyWebhookUrl: $('ntNotifyWebhook').value,
          adminAiBaseUrl: $('ntAiBaseUrl').value,
          adminAiModel: $('ntAiModel').value,
        };
        if ($('ntResendKey').value.trim()) payload.resendApiKey = $('ntResendKey').value.trim();
        if ($('ntMailWebhookToken').value.trim()) payload.mailWebhookToken = $('ntMailWebhookToken').value.trim();
        if ($('ntAiApiKey').value.trim()) payload.adminAiApiKey = $('ntAiApiKey').value.trim();
        await api('/api/notify/config', { method: 'PUT', body: JSON.stringify(payload) });
        toast('邮件、通知与 AI 配置已保存并立即生效');
        await loadAll();
      } catch (e) { toast(e.message); }
    });
    $('testNotifyBtn').addEventListener('click', async () => {
      try {
        const res = await api('/api/notify/test', { method: 'POST' });
        toast(res.message || '测试通知已触发');
      } catch (e) { toast(e.message); }
    });
    $('fbFilter').addEventListener('change', () => loadFeedback());
    $('aiRunBtn').addEventListener('click', async () => {
      const btn = $('aiRunBtn');
      btn.disabled = true;
      btn.textContent = '生成中...';
      try {
        const res = await api('/api/ai/generate', {
          method: 'POST',
          body: JSON.stringify({ mode: $('aiMode').value, prompt: $('aiPrompt').value }),
        });
        $('aiResult').textContent = res.text;
        $('aiResult').classList.remove('hidden');
      } catch (e) { toast(e.message); }
      finally { btn.disabled = false; btn.textContent = '立即生成'; }
    });

    (async () => {
      try {
        await api('/api/overview');
        $('appView').classList.remove('hidden');
        await loadAll();
      } catch {
        $('loginView').classList.remove('hidden');
      }
    })();
  </script>
</body>
</html>`;
}

async function generateAdminAiText(
  mode: string,
  prompt: string,
  env: AdminMountEnv,
): Promise<string> {
  const systemMap: Record<string, string> = {
    seo_optimize:
      '你是资深的中文产品 SEO 专家，请为「BrickDesk 拼格（一人公司与独立开发者工作台）」输出可直接使用的标题、描述与关键词建议，简洁务实。',
    release_note:
      '你是中文独立产品经理，请将输入的更新要点整理为简洁利落的产品更新公告（含一句话亮点与 3 条以内要点）。',
    feedback_reply:
      '你是 BrickDesk 拼格的产品负责人，请针对用户留言写出真诚、简短、直接的中文回复话术。',
  };
  const systemPrompt = systemMap[mode] ?? systemMap.seo_optimize!;
  const userPrompt = prompt.trim() || '请给出实用示例建议';

  const baseUrl = env.ADMIN_AI_BASE_URL?.trim();
  const apiKey = env.ADMIN_AI_API_KEY?.trim();
  if (baseUrl && apiKey) {
    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.ADMIN_AI_MODEL?.trim() || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.4,
      }),
    });
    if (!res.ok) {
      return `外部 AI 接口返回 HTTP ${res.status}`;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (text) return text;
  }

  if (env.AI && typeof env.AI.run === 'function') {
    try {
      const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 512,
        temperature: 0.4,
      });
      const text = typeof result === 'string' ? result : result?.response;
      if (text && text.trim()) return text.trim();
    } catch (err) {
      return `AI 推理暂时不可用：${err instanceof Error ? err.message : '未知错误'}`;
    }
  }

  return '当前尚未配置 AI 推理能力（可在「邮件与通知设置」中填写 OpenAI 兼容接口）。';
}

export function mountAdminRoutes(app: Hono, options: MountAdminOptions): void {
  const { store, env, onPublicConfigUpdated } = options;
  const rawPath = env.ADMIN_PATH?.trim().replace(/^\/+|\/+$/g, '');
  if (!rawPath) {
    return;
  }
  const base = `/${rawPath}`;
  const adminPassword = env.ADMIN_PASSWORD?.trim() ?? '';
  const sessionSecret = env.ADMIN_SESSION_SECRET?.trim() || adminPassword;

  async function requireAuth(c: Context) {
    if (!adminPassword || !sessionSecret) {
      return { ok: false as const, status: 503 as const, message: '后台凭据未配置' };
    }
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const payload = await verifySessionToken(sessionSecret, token);
    if (!payload) {
      return { ok: false as const, status: 401 as const, message: '未登录或会话已过期' };
    }
    return { ok: true as const, payload };
  }

  app.get(base, (c) => {
    applyNoIndexHeaders(c);
    return c.html(renderAdminHtml(rawPath, store.driver));
  });

  app.get(`${base}/`, (c) => {
    applyNoIndexHeaders(c);
    return c.html(renderAdminHtml(rawPath, store.driver));
  });

  app.post(`${base}/api/login`, async (c) => {
    applyNoIndexHeaders(c);
    if (!adminPassword || !sessionSecret) {
      return c.json({ ok: false, message: '管理员密码未配置' }, 503);
    }
    const body = (await c.req.json().catch(() => ({}))) as { password?: string };
    const provided = body.password ?? '';
    if (!provided || !timingSafeEqual(provided, adminPassword)) {
      return c.json({ ok: false, message: '密码不正确' }, 401);
    }
    const token = await signSessionToken(sessionSecret, { sub: 'admin' });
    const isHttps = c.req.url.startsWith('https://');
    setCookie(c, SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttps,
      path: base,
      maxAge: 60 * 60 * 24 * 7,
    });
    return c.json({ ok: true });
  });

  app.post(`${base}/api/logout`, (c) => {
    applyNoIndexHeaders(c);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: base });
    return c.json({ ok: true });
  });

  app.get(`${base}/api/overview`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const [stats, resolved] = await Promise.all([
      store.getAdminStats(),
      resolveEffectiveEnv(store, env),
    ]);
    const eff = resolved.effective;
    const integrations = {
      emailDelivery: hasEmailDeliveryConfigured(eff),
      adminEmailNotify: Boolean(
        eff.ADMIN_NOTIFY_EMAIL?.trim() &&
          eff.RESEND_API_KEY?.trim() &&
          eff.MAIL_FROM?.trim(),
      ),
      webhookNotify: Boolean(eff.NOTIFY_WEBHOOK_URL?.trim()),
      aiMode:
        eff.ADMIN_AI_BASE_URL?.trim() && eff.ADMIN_AI_API_KEY?.trim()
          ? 'openai-compat'
          : eff.AI && typeof eff.AI.run === 'function'
            ? 'workers-ai'
            : 'none',
    };
    return c.json({ ok: true, driver: store.driver, stats, integrations });
  });

  app.get(`${base}/api/notify/config`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const { effective } = await resolveEffectiveEnv(store, env);
    return c.json({
      mailFrom: effective.MAIL_FROM ?? '',
      adminNotifyEmail: effective.ADMIN_NOTIFY_EMAIL ?? '',
      mailWebhookUrl: effective.MAIL_WEBHOOK_URL ?? '',
      notifyWebhookUrl: effective.NOTIFY_WEBHOOK_URL ?? '',
      adminAiBaseUrl: effective.ADMIN_AI_BASE_URL ?? '',
      adminAiModel: effective.ADMIN_AI_MODEL ?? '',
      resendApiKeyMasked: maskSecret(effective.RESEND_API_KEY),
      mailWebhookTokenMasked: maskSecret(effective.MAIL_WEBHOOK_TOKEN),
      adminAiApiKeyMasked: maskSecret(effective.ADMIN_AI_API_KEY),
    });
  });

  app.put(`${base}/api/notify/config`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const body = (await c.req.json().catch(() => ({}))) as Partial<RuntimeIntegrationsConfig>;
    await store.saveRuntimeIntegrations(body);
    return c.json({ ok: true });
  });

  app.post(`${base}/api/notify/test`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const { effective } = await resolveEffectiveEnv(store, env);
    const hasNotify = Boolean(
      (effective.ADMIN_NOTIFY_EMAIL?.trim() &&
        effective.RESEND_API_KEY?.trim() &&
        effective.MAIL_FROM?.trim()) ||
        effective.NOTIFY_WEBHOOK_URL?.trim(),
    );
    if (!hasNotify) {
      return c.json(
        {
          ok: false,
          message: '请先在上方填写并保存 Resend 邮件信息或群机器人 Webhook URL',
        },
        400,
      );
    }
    const nowIso = new Date().toISOString();
    await sendFeedbackNotification(
      {
        id: 'test-notify',
        name: '后台测试',
        contact: 'system',
        category: 'general',
        content: '这是一条来自 BrickDesk 管理后台的测试通知消息。',
        pageUrl: 'https://www.brickdesk.cn/',
        status: 'new',
        adminNote: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      effective,
    );
    return c.json({ ok: true, message: '已触发测试通知，请检查邮箱或群机器人' });
  });

  app.get(`${base}/api/accounts`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const items = await store.listAccounts();
    return c.json({
      ok: true,
      items: items.map((a) => ({ ...a, maskedKey: maskSyncKey(a.syncKey) })),
    });
  });

  app.post(`${base}/api/accounts`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const body = (await c.req.json().catch(() => ({}))) as { label?: string };
    const created = await store.createQuickAccount(body.label);
    return c.json({ ok: true, ...created });
  });

  app.delete(`${base}/api/accounts/:key`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const key = decodeURIComponent(c.req.param('key'));
    const ok = await store.revokeAccount(key);
    return c.json({ ok }, ok ? 200 : 404);
  });

  app.get(`${base}/api/config`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const cfg = await store.getSiteConfig();
    return c.json(cfg);
  });

  app.put(`${base}/api/config`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const patch = (await c.req.json().catch(() => ({}))) as Partial<SiteConfigData>;
    const saved = await store.saveSiteConfig(patch);
    await onPublicConfigUpdated();
    return c.json({ ok: true, config: saved });
  });

  app.get(`${base}/api/feedback`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const rawStatus = c.req.query('status');
    const status: FeedbackStatus | undefined =
      rawStatus === 'new' || rawStatus === 'read' || rawStatus === 'resolved'
        ? rawStatus
        : undefined;
    const items = await store.listFeedback(status);
    return c.json({ ok: true, items });
  });

  app.patch(`${base}/api/feedback/:id`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      status?: FeedbackStatus;
      adminNote?: string | null;
    };
    const updated = await store.updateFeedback(id, body);
    if (!updated) return c.json({ ok: false, message: '留言不存在' }, 404);
    return c.json({ ok: true, item: updated });
  });

  app.delete(`${base}/api/feedback/:id`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const ok = await store.deleteFeedback(c.req.param('id'));
    return c.json({ ok }, ok ? 200 : 404);
  });

  app.post(`${base}/api/ai/generate`, async (c) => {
    applyNoIndexHeaders(c);
    const auth = await requireAuth(c);
    if (!auth.ok) return c.json({ ok: false, message: auth.message }, auth.status);
    const body = (await c.req.json().catch(() => ({}))) as {
      mode?: string;
      prompt?: string;
    };
    const { effective } = await resolveEffectiveEnv(store, env);
    const text = await generateAdminAiText(
      body.mode ?? 'seo_optimize',
      body.prompt ?? '',
      effective,
    );
    return c.json({ ok: true, text });
  });
}
