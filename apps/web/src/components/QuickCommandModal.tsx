import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CornerDownLeft,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  INCOME_CHANNEL_LABELS,
  formatCurrency,
  parseQuickFinanceCommand,
  type CurrencyCode,
  type ParsedQuickFinanceCommand,
} from '@brickdesk/core';
import { cn } from '@brickdesk/ui';

export interface QuickCommandModalProps {
  open: boolean;
  onClose: () => void;
  defaultCurrency: CurrencyCode;
  onSubmitFinance: (command: ParsedQuickFinanceCommand) => void | Promise<void>;
  onSubmitTask: (title: string) => void | Promise<void>;
  onSubmitNote: (text: string) => void | Promise<void>;
  onOpenAICopilot: (initialText?: string) => void;
}

type DetectedIntent =
  | { kind: 'finance'; data: ParsedQuickFinanceCommand }
  | { kind: 'task'; title: string }
  | { kind: 'note'; text: string }
  | { kind: 'empty' };

function detectIntent(
  raw: string,
  defaultCurrency: CurrencyCode,
): DetectedIntent {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'empty' };
  }

  const finance = parseQuickFinanceCommand(trimmed, defaultCurrency);
  if (finance) {
    return { kind: 'finance', data: finance };
  }

  const taskMatch = /^(?:todo|t|待办)\s+(.+)$/i.exec(trimmed);
  if (taskMatch?.[1]) {
    return { kind: 'task', title: taskMatch[1].trim() };
  }

  const noteMatch = /^(?:note|n|笔记|灵感)\s+(.+)$/i.exec(trimmed);
  if (noteMatch?.[1]) {
    return { kind: 'note', text: noteMatch[1].trim() };
  }

  return { kind: 'note', text: trimmed };
}

export function QuickCommandModal({
  open,
  onClose,
  defaultCurrency,
  onSubmitFinance,
  onSubmitTask,
  onSubmitNote,
  onOpenAICopilot,
}: QuickCommandModalProps) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const intent = useMemo(
    () => detectIntent(input, defaultCurrency),
    [defaultCurrency, input],
  );

  useEffect(() => {
    if (open) {
      setInput('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async () => {
    if (intent.kind === 'finance') {
      await onSubmitFinance(intent.data);
      onClose();
    } else if (intent.kind === 'task') {
      await onSubmitTask(intent.title);
      onClose();
    } else if (intent.kind === 'note') {
      await onSubmitNote(intent.text);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[14vh] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] shadow-[var(--solo-shadow)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--solo-border)] px-4 py-3.5">
          <Zap className="h-4 w-4 shrink-0 text-[var(--solo-accent)]" />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="+500 网站定制尾款 · -89 服务器续费 · todo 交付首页 · 随手记灵感..."
            className="w-full bg-transparent text-sm text-[var(--solo-text)] placeholder:text-[var(--solo-text-subtle)] focus:outline-none"
          />
          <kbd className="solo-kbd shrink-0">ESC</kbd>
        </div>

        {/* 实时意图预览 */}
        <div className="p-3">
          {intent.kind === 'finance' ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--solo-accent)]/40 bg-[var(--solo-accent-soft)] px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <TrendingUp className="h-4 w-4 text-[var(--solo-accent)]" />
                <div>
                  <div className="text-xs font-semibold text-[var(--solo-text)]">
                    记一笔{intent.data.kind === 'income' ? '收入' : '支出'}：
                    {intent.data.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--solo-text-muted)]">
                    自动归类渠道：{INCOME_CHANNEL_LABELS[intent.data.channel]} ·
                    写入今日流量与收入简报
                  </div>
                </div>
              </div>
              <span
                className={cn(
                  'font-mono text-sm font-semibold',
                  intent.data.kind === 'income'
                    ? 'text-[var(--solo-success)]'
                    : 'text-[var(--solo-danger)]',
                )}
              >
                {formatCurrency(
                  intent.data.kind === 'expense'
                    ? -intent.data.amount
                    : intent.data.amount,
                  intent.data.currency,
                  { showSign: true },
                )}
              </span>
            </div>
          ) : intent.kind === 'task' ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--solo-accent)]/40 bg-[var(--solo-accent-soft)] px-3.5 py-2.5">
              <Target className="h-4 w-4 text-[var(--solo-accent)]" />
              <div>
                <div className="text-xs font-semibold text-[var(--solo-text)]">
                  添加聚焦任务：{intent.title}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--solo-text-muted)]">
                  写入今日聚焦块（最多保留 3 项核心任务）
                </div>
              </div>
            </div>
          ) : intent.kind === 'note' ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <BookmarkPlus className="h-4 w-4 shrink-0 text-[var(--solo-accent)]" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[var(--solo-text)]">
                    记录灵感笔记：{intent.text}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--solo-text-subtle)]">
                    回车立即写入当日灵感剪藏块
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAICopilot(intent.text);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--solo-accent)]/40 bg-[var(--solo-accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--solo-accent)] hover:opacity-90"
              >
                <Sparkles className="h-3 w-3" />
                AI 拆解
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {[
                { prefix: '+500 网站定制尾款', desc: '自动记收入并归类' },
                { prefix: '-89 服务器续费', desc: '自动记支出入账' },
                { prefix: 'todo 完成报价单', desc: '加入今日聚焦任务' },
              ].map((sample) => (
                <button
                  key={sample.prefix}
                  type="button"
                  onClick={() => setInput(sample.prefix)}
                  className="rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] px-2.5 py-2 text-left transition-colors hover:border-[var(--solo-border-strong)] hover:bg-[var(--solo-surface-hover)]"
                >
                  <div className="font-mono text-[11px] font-medium text-[var(--solo-text)]">
                    {sample.prefix}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--solo-text-subtle)]">
                    {sample.desc}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--solo-border)] px-4 py-2 text-[11px] text-[var(--solo-text-subtle)]">
          <span>
            支持快捷前缀：<code className="text-[var(--solo-text-muted)]">+/-金额</code>{' '}
            · <code className="text-[var(--solo-text-muted)]">todo</code> ·{' '}
            <code className="text-[var(--solo-text-muted)]">note</code>
          </span>
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" />
            回车执行
          </span>
        </div>
      </div>
    </div>
  );
}
