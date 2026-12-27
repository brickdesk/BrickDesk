import { useState } from 'react';
import {
  Activity,
  Plus,
  RefreshCw,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import {
  INCOME_CHANNEL_LABELS,
  formatCurrency,
  generateId,
  parseQuickFinanceCommand,
  summarizeMetricsBrief,
  type CurrencyCode,
  type IncomeChannel,
  type MetricsBriefBlockData,
  type MonthlyMetricsSummary,
  type TransactionEntry,
  type TransactionKind,
} from '@brickdesk/core';
import { Select } from '../Select.js';
import { cn } from '../../utils/cn.js';

export interface MetricsBriefBlockViewProps {
  data: MetricsBriefBlockData;
  compact?: boolean;
  exchangeRates?: Record<CurrencyCode, number>;
  monthlySummary?: MonthlyMetricsSummary;
  onChange: (next: MetricsBriefBlockData) => void;
  onTriggerWebhook?: (endpointUrl: string) => void | Promise<void>;
}

const CHANNEL_KEYS = Object.keys(INCOME_CHANNEL_LABELS) as IncomeChannel[];

export function MetricsBriefBlockView({
  data,
  compact = false,
  exchangeRates,
  monthlySummary,
  onChange,
  onTriggerWebhook,
}: MetricsBriefBlockViewProps) {
  const [quickLine, setQuickLine] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [editingTraffic, setEditingTraffic] = useState(false);

  const [txKind, setTxKind] = useState<TransactionKind>('income');
  const [txChannel, setTxChannel] = useState<IncomeChannel>('freelance');
  const [txAmount, setTxAmount] = useState('');
  const [txLabel, setTxLabel] = useState('');
  const [uvDraft, setUvDraft] = useState(String(data.traffic.uv));
  const [pvDraft, setPvDraft] = useState(String(data.traffic.pv));

  const summary = summarizeMetricsBrief(data, exchangeRates);

  const handleQuickAdd = () => {
    setQuickError(null);
    const parsed = parseQuickFinanceCommand(quickLine, data.baseCurrency);
    if (!parsed) {
      setQuickError('格式示例：+500 网站定制尾款 或 -89 服务器续费');
      return;
    }
    const entry: TransactionEntry = {
      id: generateId(),
      kind: parsed.kind,
      channel: parsed.channel,
      label: parsed.label,
      amount: parsed.amount,
      currency: parsed.currency,
      occurredAt: new Date().toISOString(),
      source: 'quick_command',
    };
    onChange({
      ...data,
      transactions: [entry, ...data.transactions],
    });
    setQuickLine('');
  };

  const handleFullAdd = () => {
    const amount = Number(txAmount);
    if (!txLabel.trim() || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    const entry: TransactionEntry = {
      id: generateId(),
      kind: txKind,
      channel: txChannel,
      label: txLabel.trim(),
      amount,
      currency: data.baseCurrency,
      occurredAt: new Date().toISOString(),
      source: 'manual',
    };
    onChange({
      ...data,
      transactions: [entry, ...data.transactions],
    });
    setTxAmount('');
    setTxLabel('');
    setFormOpen(false);
  };

  const handleSaveTraffic = () => {
    onChange({
      ...data,
      traffic: {
        ...data.traffic,
        uv: Math.max(0, Math.round(Number(uvDraft) || 0)),
        pv: Math.max(0, Math.round(Number(pvDraft) || 0)),
        updatedAt: new Date().toISOString(),
      },
    });
    setEditingTraffic(false);
  };

  const handleDeleteTx = (id: string) => {
    onChange({
      ...data,
      transactions: data.transactions.filter((tx) => tx.id !== id),
    });
  };

  const channelEntries = CHANNEL_KEYS.map((channel) => ({
    channel,
    amount: summary.incomeByChannel[channel] ?? 0,
  })).filter((entry) => entry.amount > 0);

  return (
    <div className="space-y-3">
      {/* 4 格核心指标 */}
      <div
        className={cn(
          'grid gap-2',
          compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4',
        )}
      >
        <button
          type="button"
          onClick={() => {
            setUvDraft(String(data.traffic.uv));
            setPvDraft(String(data.traffic.pv));
            setEditingTraffic((prev) => !prev);
          }}
          className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5 text-left transition-colors hover:border-[var(--solo-accent)]"
        >
          <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--solo-text-subtle)]">
            <span className="truncate">UV / PV</span>
            <Activity className="h-3 w-3 shrink-0" />
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-[var(--solo-text)]">
            {summary.uv.toLocaleString('zh-CN')} /{' '}
            {summary.pv.toLocaleString('zh-CN')}
          </div>
        </button>

        <div className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5">
          <div className="text-[11px] text-[var(--solo-text-subtle)]">今日收入</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[var(--solo-success)]">
            {formatCurrency(summary.totalIncome, summary.baseCurrency)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5">
          <div className="text-[11px] text-[var(--solo-text-subtle)]">今日支出</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[var(--solo-danger)]">
            {formatCurrency(summary.totalExpense, summary.baseCurrency)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5">
          <div className="text-[11px] text-[var(--solo-text-subtle)]">今日净额</div>
          <div
            className={cn(
              'mt-1 font-mono text-sm font-semibold',
              summary.netIncome >= 0
                ? 'text-[var(--solo-text)]'
                : 'text-[var(--solo-danger)]',
            )}
          >
            {formatCurrency(summary.netIncome, summary.baseCurrency, {
              showSign: true,
            })}
          </div>
        </div>
      </div>

      {/* 本月净收入汇总条 */}
      {monthlySummary ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--solo-accent)]/30 bg-[var(--solo-accent-soft)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--solo-text)]">
            {monthlySummary.yearMonth} 本月汇总（活跃 {monthlySummary.activeDays} 天）
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="text-[var(--solo-text-muted)]">
              UV {monthlySummary.uv.toLocaleString('zh-CN')}
            </span>
            <span className="text-[var(--solo-success)]">
              收入 {formatCurrency(monthlySummary.totalIncome, monthlySummary.baseCurrency)}
            </span>
            <span className="text-[var(--solo-danger)]">
              支出 {formatCurrency(monthlySummary.totalExpense, monthlySummary.baseCurrency)}
            </span>
            <span className="font-semibold text-[var(--solo-text)]">
              净收入{' '}
              {formatCurrency(monthlySummary.netIncome, monthlySummary.baseCurrency, {
                showSign: true,
              })}
            </span>
          </div>
        </div>
      ) : null}

      {/* 编辑流量 UV/PV */}
      {editingTraffic ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5">
          <input
            type="number"
            min={0}
            value={uvDraft}
            onChange={(e) => setUvDraft(e.target.value)}
            placeholder="UV"
            className="solo-input w-28 font-mono"
          />
          <input
            type="number"
            min={0}
            value={pvDraft}
            onChange={(e) => setPvDraft(e.target.value)}
            placeholder="PV"
            className="solo-input w-28 font-mono"
          />
          <button
            type="button"
            onClick={handleSaveTraffic}
            className="rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white"
          >
            更新流量
          </button>
          <button
            type="button"
            onClick={() => setEditingTraffic(false)}
            className="rounded-lg border border-[var(--solo-border)] px-2.5 py-1.5 text-xs text-[var(--solo-text-muted)]"
          >
            取消
          </button>
        </div>
      ) : null}

      {/* 各渠道收入分布 */}
      {channelEntries.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {channelEntries.map(({ channel, amount }) => (
            <span
              key={channel}
              className="rounded-md border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--solo-text-muted)]"
            >
              {INCOME_CHANNEL_LABELS[channel]}{' '}
              <span className="font-mono font-medium text-[var(--solo-text)]">
                {formatCurrency(amount, summary.baseCurrency)}
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {/* 快捷记账输入条 */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Zap className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--solo-accent)]" />
            <input
              value={quickLine}
              onChange={(e) => {
                setQuickLine(e.target.value);
                if (quickError) setQuickError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickLine.trim()) {
                  handleQuickAdd();
                }
              }}
              placeholder="+500 尾款 / -89 续费（回车入账）"
              className="solo-input pl-8"
            />
          </div>
          <button
            type="button"
            onClick={() => setFormOpen((prev) => !prev)}
            title="展开完整记账表单"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setWebhookOpen((prev) => !prev)}
            title="配置统计 Webhook 槽位"
            className={cn(
              'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[var(--solo-text-muted)] transition-colors',
              data.webhook?.enabled
                ? 'border-[var(--solo-accent)] bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]'
                : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] hover:text-[var(--solo-text)]',
            )}
          >
            <Webhook className="h-3.5 w-3.5" />
          </button>
        </div>
        {quickError ? (
          <p className="text-[11px] text-[var(--solo-warning)]">{quickError}</p>
        ) : null}
      </div>

      {/* 完整收支表单 */}
      {formOpen ? (
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5 sm:grid-cols-5">
          <Select
            value={txKind}
            options={[
              { value: 'income', label: '收入' },
              { value: 'expense', label: '支出' },
            ]}
            onChange={(val) => setTxKind(val)}
            ariaLabel="收支类型"
          />
          <Select
            value={txChannel}
            options={CHANNEL_KEYS.map((ch) => ({
              value: ch,
              label: INCOME_CHANNEL_LABELS[ch],
            }))}
            onChange={(val) => setTxChannel(val)}
            ariaLabel="收入渠道"
          />
          <input
            type="number"
            min={0}
            value={txAmount}
            onChange={(e) => setTxAmount(e.target.value)}
            placeholder="金额"
            className="solo-input font-mono"
          />
          <input
            value={txLabel}
            onChange={(e) => setTxLabel(e.target.value)}
            placeholder="说明"
            className="solo-input"
          />
          <button
            type="button"
            onClick={handleFullAdd}
            className="col-span-2 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white sm:col-span-1"
          >
            记一笔
          </button>
        </div>
      ) : null}

      {/* Webhook 槽位配置 */}
      {webhookOpen ? (
        <div className="space-y-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
          <div className="flex items-center justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--solo-text)]">
              <input
                type="checkbox"
                checked={data.webhook?.enabled ?? false}
                onChange={(e) =>
                  onChange({
                    ...data,
                    webhook: {
                      enabled: e.target.checked,
                      endpointUrl: data.webhook?.endpointUrl ?? '',
                      secretHeader: data.webhook?.secretHeader ?? '',
                      lastSyncedAt: data.webhook?.lastSyncedAt ?? null,
                    },
                  })
                }
                className="accent-[var(--solo-accent)]"
              />
              启用统计 / 收入 Webhook 槽位
            </label>
            {onTriggerWebhook && data.webhook?.endpointUrl ? (
              <button
                type="button"
                onClick={() => void onTriggerWebhook(data.webhook?.endpointUrl ?? '')}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--solo-border)] px-2 py-1 text-[11px] text-[var(--solo-text-muted)] hover:text-[var(--solo-text)]"
              >
                <RefreshCw className="h-3 w-3" />
                拉取数据
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={data.webhook?.endpointUrl ?? ''}
              onChange={(e) =>
                onChange({
                  ...data,
                  webhook: {
                    enabled: data.webhook?.enabled ?? false,
                    endpointUrl: e.target.value,
                    secretHeader: data.webhook?.secretHeader ?? '',
                    lastSyncedAt: data.webhook?.lastSyncedAt ?? null,
                  },
                })
              }
              placeholder="Webhook URL（如 https://your-api.cn/metrics）"
              className="solo-input font-mono text-xs"
            />
            <input
              type="password"
              value={data.webhook?.secretHeader ?? ''}
              onChange={(e) =>
                onChange({
                  ...data,
                  webhook: {
                    enabled: data.webhook?.enabled ?? false,
                    endpointUrl: data.webhook?.endpointUrl ?? '',
                    secretHeader: e.target.value,
                    lastSyncedAt: data.webhook?.lastSyncedAt ?? null,
                  },
                })
              }
              placeholder="签名密钥 / Token（可选）"
              className="solo-input font-mono text-xs"
            />
          </div>
        </div>
      ) : null}

      {/* 当日流水列表 */}
      {data.transactions.length > 0 ? (
        <div className="solo-scroll max-h-56 space-y-1 overflow-y-auto">
          {data.transactions.map((tx) => (
            <div
              key={tx.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-3 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    tx.kind === 'income'
                      ? 'bg-[var(--solo-success)]'
                      : 'bg-[var(--solo-danger)]',
                  )}
                />
                <span className="truncate text-[var(--solo-text)]">{tx.label}</span>
                <span className="shrink-0 rounded bg-[var(--solo-bg)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-subtle)]">
                  {INCOME_CHANNEL_LABELS[tx.channel]}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={cn(
                    'font-mono font-medium',
                    tx.kind === 'income'
                      ? 'text-[var(--solo-success)]'
                      : 'text-[var(--solo-danger)]',
                  )}
                >
                  {formatCurrency(
                    tx.kind === 'expense' ? -Math.abs(tx.amount) : Math.abs(tx.amount),
                    tx.currency,
                    { showSign: true },
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteTx(tx.id)}
                  className="rounded p-0.5 text-[var(--solo-text-subtle)] hover:text-[var(--solo-danger)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
