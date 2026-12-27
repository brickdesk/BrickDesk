import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Send,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { FeedbackSubmitResponse, PublicSiteConfig } from '@brickdesk/core';
import { Select, cn } from '@brickdesk/ui';

export interface FeedbackCommunityModalProps {
  open: boolean;
  onClose: () => void;
  endpoint: string;
  siteConfig?: Partial<PublicSiteConfig>;
}

const DEFAULT_SYNC_ENDPOINT = 'https://sync.brickdesk.cn';

export function FeedbackCommunityModal({
  open,
  onClose,
  endpoint,
  siteConfig,
}: FeedbackCommunityModalProps) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [category, setCategory] = useState<'feature' | 'bug' | 'general'>(
    'feature',
  );
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  const tgUrl = siteConfig?.telegramUrl?.trim() ?? '';
  const wxInfo = siteConfig?.wechatGroupInfo?.trim() ?? '';
  const wxQr = siteConfig?.wechatQrUrl?.trim() ?? '';
  const qqInfo = siteConfig?.qqGroupInfo?.trim() ?? '';
  const qqIsUrl = /^https?:\/\//i.test(qqInfo);
  const hasTelegram = Boolean(tgUrl);
  const hasWechat = Boolean(wxInfo || wxQr);
  const hasQq = Boolean(qqInfo);
  const hasLinkCards = hasTelegram || hasQq;
  const communityCount = [hasTelegram, hasWechat, hasQq].filter(Boolean).length;

  const handleSubmit = async () => {
    if (!content.trim() || content.trim().length < 2) {
      setStatus({ ok: false, message: '请填写具体的建议或问题描述' });
      return;
    }
    const base = (endpoint || DEFAULT_SYNC_ENDPOINT).trim().replace(/\/+$/, '');
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`${base}/v1/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || undefined,
          contact: contact.trim() || undefined,
          category,
          content: content.trim(),
          pageUrl: typeof window !== 'undefined' ? window.location.href : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as FeedbackSubmitResponse;
      if (!res.ok || !data.ok) {
        throw new Error(data.message || `提交失败（HTTP ${res.status}）`);
      }
      setContent('');
      setStatus({ ok: true, message: data.message || '感谢反馈，已收到你的建议' });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : '提交反馈失败',
      });
    } finally {
      setBusy(false);
    }
  };

  const renderChannelRow = (kind: 'telegram' | 'qq') => {
    const isTg = kind === 'telegram';
    const url = isTg ? tgUrl : qqIsUrl ? qqInfo : '';
    return (
      <div
        key={kind}
        className="flex flex-1 items-center justify-between gap-3 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] px-4 py-3.5 transition-colors hover:border-[var(--solo-border-strong)]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
              isTg
                ? 'bg-sky-500/12 text-sky-500'
                : 'bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]',
            )}
          >
            {isTg ? (
              <Send className="h-[18px] w-[18px]" />
            ) : (
              <Users className="h-[18px] w-[18px]" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--solo-text)]">
              {isTg ? 'Telegram 电报群' : 'QQ 交流群'}
            </div>
            <div className="mt-0.5 truncate text-[11.5px] text-[var(--solo-text-subtle)]">
              {isTg
                ? '即时交流与版本更新推送'
                : qqIsUrl
                  ? '国内直连，随时提问反馈'
                  : `群号：${qqInfo}`}
            </div>
          </div>
        </div>

        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--solo-text)] transition-colors hover:border-[var(--solo-accent)] hover:text-[var(--solo-accent)]"
          >
            加入
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface)] shadow-[var(--solo-shadow)]">
        <div className="flex items-center justify-between border-b border-[var(--solo-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]">
              <MessageSquarePlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--solo-text)]">
                反馈与用户交流群
              </h2>
              <p className="text-[11px] text-[var(--solo-text-subtle)]">
                提需求、报问题，与其他一人公司和独立开发者交流
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--solo-text-subtle)] transition-colors hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="solo-scroll max-h-[78vh] space-y-5 overflow-y-auto p-5">
          {/* 交流群区：左列表右二维码对称均衡布局，告别空白 */}
          {communityCount > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--solo-text)]">
                <Users className="h-3.5 w-3.5 text-[var(--solo-accent)]" />
                加入交流群
              </div>

              {hasWechat && hasLinkCards ? (
                <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-12">
                  {/* 左侧：Telegram / QQ 紧凑横条卡片 */}
                  <div className="flex flex-col gap-3 sm:col-span-7">
                    {hasTelegram ? renderChannelRow('telegram') : null}
                    {hasQq ? renderChannelRow('qq') : null}
                  </div>

                  {/* 右侧：微信居中二维码卡片 */}
                  <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] px-4 py-3.5 text-center sm:col-span-5">
                    <div className="mb-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--solo-text)]">
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
                      微信交流群
                    </div>
                    {wxQr ? (
                      <div className="rounded-xl border border-[var(--solo-border)] bg-white p-1.5 shadow-sm">
                        <img
                          src={wxQr}
                          alt="微信交流群二维码"
                          className="h-24 w-24 rounded-md object-contain"
                        />
                      </div>
                    ) : null}
                    {wxInfo ? (
                      <p className="mt-2 max-w-[190px] break-words text-[11px] leading-relaxed text-[var(--solo-text-subtle)]">
                        {wxInfo}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {hasTelegram ? renderChannelRow('telegram') : null}
                  {hasQq ? renderChannelRow('qq') : null}
                  {hasWechat ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] px-4 py-3.5 text-center sm:col-span-2">
                      <div className="mb-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--solo-text)]">
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
                        微信交流群
                      </div>
                      {wxQr ? (
                        <div className="rounded-xl border border-[var(--solo-border)] bg-white p-1.5 shadow-sm">
                          <img
                            src={wxQr}
                            alt="微信交流群二维码"
                            className="h-28 w-28 rounded-md object-contain"
                          />
                        </div>
                      ) : null}
                      {wxInfo ? (
                        <p className="mt-2 break-words text-[11px] text-[var(--solo-text-subtle)]">
                          {wxInfo}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {/* 反馈表单：统一高度与对齐 */}
          <div
            className={cn(
              'space-y-3',
              communityCount > 0 && 'border-t border-[var(--solo-border)] pt-4',
            )}
          >
            <div className="text-xs font-semibold text-[var(--solo-text)]">
              提交反馈或建议
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[var(--solo-text-muted)]">
                  反馈类型
                </label>
                <Select
                  value={category}
                  options={[
                    { value: 'feature', label: '功能建议' },
                    { value: 'bug', label: '问题反馈' },
                    { value: 'general', label: '其他留言' },
                  ]}
                  onChange={(val) =>
                    setCategory(val as 'feature' | 'bug' | 'general')
                  }
                  triggerClassName="h-9"
                  ariaLabel="反馈类型"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[var(--solo-text-muted)]">
                  怎么称呼你（可选）
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：林工"
                  className="solo-input h-9 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[var(--solo-text-muted)]">
                  联系方式（可选）
                </label>
                <input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="邮箱或微信"
                  className="solo-input h-9 text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-[11.5px] font-medium text-[var(--solo-text-muted)]">
                具体内容
              </label>
              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="描述你希望新增的功能、使用体验或遇到的问题..."
                className="solo-input resize-y py-2.5 text-[13px]"
              />
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSubmit()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                提交反馈
              </button>
            </div>
          </div>

          {status ? (
            <div
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs',
                status.ok
                  ? 'border-[var(--solo-success)]/40 bg-[var(--solo-success-soft)] text-[var(--solo-success)]'
                  : 'border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)] text-[var(--solo-danger)]',
              )}
            >
              {status.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{status.message}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
