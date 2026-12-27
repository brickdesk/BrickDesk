import type { FeedbackRecord } from './stores/types.js';

export interface MailerEnv {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  MAIL_WEBHOOK_URL?: string;
  MAIL_WEBHOOK_TOKEN?: string;
  ADMIN_NOTIFY_EMAIL?: string;
  NOTIFY_WEBHOOK_URL?: string;
}

export interface SendVerificationEmailOptions {
  email: string;
  code: string;
  expiresInSeconds: number;
}

export function hasEmailDeliveryConfigured(env: MailerEnv): boolean {
  return Boolean(
    (env.RESEND_API_KEY?.trim() && env.MAIL_FROM?.trim()) ||
      env.MAIL_WEBHOOK_URL?.trim(),
  );
}

async function sendViaResend(
  env: MailerEnv,
  to: string,
  subject: string,
  text: string,
): Promise<void> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.MAIL_FROM?.trim();
  if (!apiKey || !from) return;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
    }),
  });
  if (!res.ok) {
    throw new Error(`Resend 邮件发送失败：HTTP ${res.status}`);
  }
}

/**
 * 发送邮箱验证码（支持 Resend API、通用 Webhook，未配置时输出日志）
 */
export async function sendVerificationEmail(
  options: SendVerificationEmailOptions,
  env: MailerEnv = {},
): Promise<{ delivered: boolean; channel: 'resend' | 'webhook' | 'log' }> {
  const minutes = Math.max(1, Math.round(options.expiresInSeconds / 60));
  const subject = 'BrickDesk 拼格同步服务验证码';
  const text = `您的 BrickDesk 拼格同步验证码为：${options.code}，有效期 ${minutes} 分钟。如非本人操作请忽略。`;

  if (env.RESEND_API_KEY?.trim() && env.MAIL_FROM?.trim()) {
    await sendViaResend(env, options.email, subject, text);
    return { delivered: true, channel: 'resend' };
  }

  const webhookUrl = env.MAIL_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const token = env.MAIL_WEBHOOK_TOKEN?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: options.email,
        subject,
        code: options.code,
        text,
      }),
    });
    if (!res.ok) {
      throw new Error(`邮件发送网关返回异常状态：HTTP ${res.status}`);
    }
    return { delivered: true, channel: 'webhook' };
  }

  console.info(
    `[BrickDesk Mailer] 邮箱=${options.email} 验证码=${options.code}（${options.expiresInSeconds}s 内有效）`,
  );
  return { delivered: false, channel: 'log' };
}

/**
 * 异步通知新用户留言（支持邮件提醒与群机器人 Webhook）
 */
export async function sendFeedbackNotification(
  feedback: FeedbackRecord,
  env: MailerEnv = {},
): Promise<void> {
  const categoryLabel =
    feedback.category === 'bug'
      ? '问题反馈'
      : feedback.category === 'feature'
        ? '功能建议'
        : '常规留言';
  const subject = `[BrickDesk 新${categoryLabel}] ${feedback.name || '匿名用户'}`;
  const text = [
    `类型：${categoryLabel}`,
    `称呼：${feedback.name || '未填写'}`,
    `联系：${feedback.contact || '未填写'}`,
    `来源：${feedback.pageUrl || '未知'}`,
    `时间：${feedback.createdAt}`,
    '',
    feedback.content,
  ].join('\n');

  const tasks: Promise<unknown>[] = [];

  const adminEmail = env.ADMIN_NOTIFY_EMAIL?.trim();
  if (adminEmail && env.RESEND_API_KEY?.trim() && env.MAIL_FROM?.trim()) {
    tasks.push(
      sendViaResend(env, adminEmail, subject, text).catch((err) => {
        console.error('[BrickDesk Notify] 邮件提醒失败:', err);
      }),
    );
  }

  const notifyWebhook = env.NOTIFY_WEBHOOK_URL?.trim();
  if (notifyWebhook) {
    tasks.push(
      fetch(notifyWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msg_type: 'text',
          msgtype: 'text',
          content: { text: `${subject}\n${text}` },
          text: { content: `${subject}\n${text}` },
        }),
      }).catch((err) => {
        console.error('[BrickDesk Notify] Webhook 提醒失败:', err);
      }),
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}
