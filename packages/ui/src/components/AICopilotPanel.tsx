import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Settings2,
  Sparkles,
  Wand2,
  XCircle,
} from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  INCOME_CHANNEL_LABELS,
  formatCurrency,
  type AICopilotConfig,
  type AICopilotProviderPreset,
  type CurrencyCode,
} from '@brickdesk/core';
import {
  parseNaturalNoteWithAI,
  testAICopilotConnection,
  type AICopilotParseResult,
  type AICopilotParsedTask,
  type AICopilotParsedTransaction,
} from '../utils/ai-copilot.js';
import { cn } from '../utils/cn.js';

export interface AICopilotPanelProps {
  config: AICopilotConfig;
  defaultCurrency?: CurrencyCode;
  initialInput?: string;
  onSaveConfig: (next: AICopilotConfig) => void | Promise<void>;
  onApplyTasks?: (tasks: AICopilotParsedTask[]) => void | Promise<void>;
  onApplyTransactions?: (
    transactions: AICopilotParsedTransaction[],
  ) => void | Promise<void>;
  onApplyNotes?: (notes: string[]) => void | Promise<void>;
  className?: string;
}

const PROVIDER_ORDER: readonly AICopilotProviderPreset[] = [
  'siliconflow',
  'bailian',
  'zhipu',
  'custom',
];

export function AICopilotPanel({
  config,
  defaultCurrency = 'CNY',
  initialInput,
  onSaveConfig,
  onApplyTasks,
  onApplyTransactions,
  onApplyNotes,
  className,
}: AICopilotPanelProps) {
  const [tab, setTab] = useState<'parse' | 'settings'>(
    initialInput?.trim() || config.apiKey.trim() ? 'parse' : 'settings',
  );
  const [draftConfig, setDraftConfig] = useState<AICopilotConfig>(config);
  const [rawInput, setRawInput] = useState(initialInput ?? '');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<AICopilotParseResult | null>(null);
  const [selectedTasks, setSelectedTasks] = useState<Set<number>>(new Set());
  const [selectedTxs, setSelectedTxs] = useState<Set<number>>(new Set());
  const [selectedNotes, setSelectedNotes] = useState<Set<number>>(new Set());
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  useEffect(() => {
    if (initialInput !== undefined) {
      setRawInput(initialInput);
      if (initialInput.trim()) {
        setTab('parse');
      }
    }
  }, [initialInput]);

  const handleSelectProvider = (preset: AICopilotProviderPreset) => {
    const info = AI_PROVIDER_DEFAULTS[preset];
    setDraftConfig((prev) => ({
      ...prev,
      provider: preset,
      baseUrl: preset === 'custom' ? prev.baseUrl : info.baseUrl,
      model: preset === 'custom' ? prev.model : info.defaultModel,
    }));
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testAICopilotConnection(draftConfig);
    setTestResult(result);
    setTesting(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveConfig({ ...draftConfig, enabled: Boolean(draftConfig.apiKey.trim()) });
      setTestResult({ ok: true, message: '配置已保存至本地' });
    } finally {
      setSaving(false);
    }
  };

  const handleParse = async () => {
    setParsing(true);
    setParseError(null);
    setApplyFeedback(null);
    try {
      const result = await parseNaturalNoteWithAI(rawInput, draftConfig, {
        defaultCurrency,
      });
      setParsed(result);
      setSelectedTasks(new Set(result.tasks.map((_, i) => i)));
      setSelectedTxs(new Set(result.transactions.map((_, i) => i)));
      setSelectedNotes(new Set(result.notes.map((_, i) => i)));
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '拆解失败，请重试');
    } finally {
      setParsing(false);
    }
  };

  const handleApplySelected = async () => {
    if (!parsed) return;
    const tasksToApply = parsed.tasks.filter((_, i) => selectedTasks.has(i));
    const txsToApply = parsed.transactions.filter((_, i) => selectedTxs.has(i));
    const notesToApply = parsed.notes.filter((_, i) => selectedNotes.has(i));

    if (tasksToApply.length > 0 && onApplyTasks) {
      await onApplyTasks(tasksToApply);
    }
    if (txsToApply.length > 0 && onApplyTransactions) {
      await onApplyTransactions(txsToApply);
    }
    if (notesToApply.length > 0 && onApplyNotes) {
      await onApplyNotes(notesToApply);
    }

    const total = tasksToApply.length + txsToApply.length + notesToApply.length;
    setApplyFeedback(
      total > 0 ? `已写入 ${total} 条结构化记录到当前日期页面` : '请至少勾选一条记录',
    );
  };

  const toggleIndex = (
    current: Set<number>,
    setter: (next: Set<number>) => void,
    idx: number,
  ) => {
    const next = new Set(current);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setter(next);
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--solo-border)] bg-[var(--solo-surface)] p-4',
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-[var(--solo-text)]">
              AI 副驾
            </h3>
            <p className="text-[11px] text-[var(--solo-text-subtle)]">
              兼容 OpenAI 格式 · 支持国内大模型直连
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('parse')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              tab === 'parse'
                ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                : 'text-[var(--solo-text-subtle)] hover:text-[var(--solo-text)]',
            )}
          >
            <Wand2 className="h-3 w-3" />
            拆解碎碎念
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              tab === 'settings'
                ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                : 'text-[var(--solo-text-subtle)] hover:text-[var(--solo-text)]',
            )}
          >
            <Settings2 className="h-3 w-3" />
            模型配置
          </button>
        </div>
      </div>

      {tab === 'parse' ? (
        <div className="space-y-3">
          <textarea
            rows={4}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="例如：今天下午先把官网改版交付，顺便提醒张总结 1800 尾款，刚买了阿里云域名花了 35 元，有个新想法是做个周报生成器。"
            className="solo-input resize-none"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--solo-text-subtle)]">
              当前模型：{draftConfig.model || '未配置'}
            </span>
            <button
              type="button"
              disabled={parsing || !rawInput.trim()}
              onClick={() => void handleParse()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {parsing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              智能拆解
            </button>
          </div>

          {parseError ? (
            <div className="rounded-lg border border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)] px-3 py-2 text-xs text-[var(--solo-danger)]">
              {parseError}
            </div>
          ) : null}

          {parsed ? (
            <div className="space-y-3 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
              {parsed.summary ? (
                <p className="text-xs text-[var(--solo-text-muted)]">
                  摘要：{parsed.summary}
                </p>
              ) : null}

              {parsed.tasks.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[var(--solo-text-subtle)]">
                    待办任务（{parsed.tasks.length}）
                  </div>
                  {parsed.tasks.map((task, idx) => (
                    <label
                      key={`task-${idx}`}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-[var(--solo-surface-hover)]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTasks.has(idx)}
                        onChange={() =>
                          toggleIndex(selectedTasks, setSelectedTasks, idx)
                        }
                        className="accent-[var(--solo-accent)]"
                      />
                      <span className="flex-1 text-[var(--solo-text)]">
                        {task.title}
                      </span>
                      {task.estimatedMinutes ? (
                        <span className="text-[11px] text-[var(--solo-text-subtle)]">
                          约 {task.estimatedMinutes} 分钟
                        </span>
                      ) : null}
                    </label>
                  ))}
                </div>
              ) : null}

              {parsed.transactions.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[var(--solo-text-subtle)]">
                    收支账目（{parsed.transactions.length}）
                  </div>
                  {parsed.transactions.map((tx, idx) => (
                    <label
                      key={`tx-${idx}`}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-[var(--solo-surface-hover)]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTxs.has(idx)}
                        onChange={() =>
                          toggleIndex(selectedTxs, setSelectedTxs, idx)
                        }
                        className="accent-[var(--solo-accent)]"
                      />
                      <span className="flex-1 text-[var(--solo-text)]">
                        {tx.label}
                      </span>
                      <span className="rounded bg-[var(--solo-surface)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-subtle)]">
                        {INCOME_CHANNEL_LABELS[tx.channel]}
                      </span>
                      <span
                        className={cn(
                          'font-mono font-medium',
                          tx.kind === 'income'
                            ? 'text-[var(--solo-success)]'
                            : 'text-[var(--solo-danger)]',
                        )}
                      >
                        {formatCurrency(
                          tx.kind === 'expense' ? -tx.amount : tx.amount,
                          tx.currency,
                          { showSign: true },
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}

              {parsed.notes.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[var(--solo-text-subtle)]">
                    灵感笔记（{parsed.notes.length}）
                  </div>
                  {parsed.notes.map((note, idx) => (
                    <label
                      key={`note-${idx}`}
                      className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-xs hover:bg-[var(--solo-surface-hover)]"
                    >
                      <input
                        type="checkbox"
                        checked={selectedNotes.has(idx)}
                        onChange={() =>
                          toggleIndex(selectedNotes, setSelectedNotes, idx)
                        }
                        className="mt-0.5 accent-[var(--solo-accent)]"
                      />
                      <span className="flex-1 text-[var(--solo-text)]">{note}</span>
                    </label>
                  ))}
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2 border-t border-[var(--solo-border)] pt-2">
                <span className="text-[11px] text-[var(--solo-success)]">
                  {applyFeedback ?? ''}
                </span>
                <button
                  type="button"
                  onClick={() => void handleApplySelected()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  写入对应区块
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {PROVIDER_ORDER.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleSelectProvider(preset)}
                className={cn(
                  'rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors',
                  draftConfig.provider === preset
                    ? 'border-[var(--solo-accent)] bg-[var(--solo-accent-soft)] text-[var(--solo-text)]'
                    : 'border-[var(--solo-border)] bg-[var(--solo-bg)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)]',
                )}
              >
                {AI_PROVIDER_DEFAULTS[preset].label.split(' ')[0]}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                Base URL
              </label>
              <input
                value={draftConfig.baseUrl}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
                }
                placeholder="https://api.siliconflow.cn/v1"
                className="solo-input font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                API Key（仅存本地 IndexedDB）
              </label>
              <input
                type="password"
                value={draftConfig.apiKey}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, apiKey: e.target.value }))
                }
                placeholder="sk-..."
                className="solo-input font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                  模型名称
                </label>
                <input
                  value={draftConfig.model}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({ ...prev, model: e.target.value }))
                  }
                  placeholder="Qwen/Qwen2.5-7B-Instruct"
                  className="solo-input font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--solo-text-muted)]">
                  Temperature
                </label>
                <input
                  type="number"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={draftConfig.temperature}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      temperature: Number(e.target.value) || 0,
                    }))
                  }
                  className="solo-input font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {testResult ? (
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs',
                testResult.ok
                  ? 'border-[var(--solo-success)]/40 bg-[var(--solo-success-soft)] text-[var(--solo-success)]'
                  : 'border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)] text-[var(--solo-danger)]',
              )}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-50"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              测试连接
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              保存配置
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
