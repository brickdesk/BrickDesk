import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  Plus,
  ShieldCheck,
  Tags,
  Trash2,
} from 'lucide-react';
import {
  ASSET_CATEGORY_LABELS,
  RENEWAL_CYCLE_LABELS,
  addDays,
  evaluateAssetRenewals,
  formatCurrency,
  formatRenewalCycleLabel,
  generateId,
  getLocalDateString,
  getNextCycleExpiry,
  resolveAssetCategoryLabel,
  summarizeAssetRenewals,
  type AssetCategory,
  type AssetRenewalBlockData,
  type AssetRenewalItem,
  type BuiltinAssetCategory,
  type CurrencyCode,
  type RenewalCycle,
} from '@brickdesk/core';
import { Select } from '../Select.js';
import { cn } from '../../utils/cn.js';

export interface AssetRenewalBlockViewProps {
  data: AssetRenewalBlockData;
  compact?: boolean;
  exchangeRates?: Record<CurrencyCode, number>;
  referenceDate?: string;
  onChange: (next: AssetRenewalBlockData) => void;
}

const BUILTIN_CATEGORY_KEYS = Object.keys(
  ASSET_CATEGORY_LABELS,
) as BuiltinAssetCategory[];
const CYCLE_KEYS = Object.keys(RENEWAL_CYCLE_LABELS) as RenewalCycle[];
const CURRENCIES: readonly CurrencyCode[] = ['CNY', 'USD', 'HKD', 'EUR', 'JPY'];

interface DraftAsset {
  name: string;
  category: AssetCategory;
  provider: string;
  expiryDate: string;
  renewalAmount: string;
  currency: CurrencyCode;
  cycle: RenewalCycle;
  customCycleDays: string;
  autoRenew: boolean;
}

export function AssetRenewalBlockView({
  data,
  compact = false,
  exchangeRates,
  referenceDate,
  onChange,
}: AssetRenewalBlockViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [catMgrOpen, setCatMgrOpen] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftAsset>({
    name: '',
    category: 'domain',
    provider: '',
    expiryDate: addDays(getLocalDateString(), 30),
    renewalAmount: '',
    currency: 'CNY',
    cycle: 'yearly',
    customCycleDays: '180',
    autoRenew: false,
  });

  const allCategories = useMemo(() => {
    const builtins = BUILTIN_CATEGORY_KEYS.map((key) => ({
      id: key as string,
      label: resolveAssetCategoryLabel(key, data),
      isBuiltin: true,
    }));
    const customs = (data.customCategories ?? []).map((c) => ({
      id: c.id,
      label: resolveAssetCategoryLabel(c.id, data),
      isBuiltin: false,
    }));
    return [...builtins, ...customs];
  }, [data]);

  const evaluated = evaluateAssetRenewals(data.items, {
    referenceDate,
    warningThresholdDays: data.warningThresholdDays,
    criticalThresholdDays: data.criticalThresholdDays,
  });

  const summary = summarizeAssetRenewals(data.items, {
    referenceDate,
    warningThresholdDays: data.warningThresholdDays,
    criticalThresholdDays: data.criticalThresholdDays,
    exchangeRates,
  });

  const openCreate = () => {
    setEditingId(null);
    setDraft({
      name: '',
      category: 'domain',
      provider: '',
      expiryDate: addDays(getLocalDateString(), 30),
      renewalAmount: '',
      currency: 'CNY',
      cycle: 'yearly',
      customCycleDays: '180',
      autoRenew: false,
    });
    setFormOpen(true);
  };

  const openEdit = (item: AssetRenewalItem) => {
    setEditingId(item.id);
    setDraft({
      name: item.name,
      category: item.category,
      provider: item.provider ?? '',
      expiryDate: item.expiryDate,
      renewalAmount: String(item.renewalAmount),
      currency: item.currency,
      cycle: item.cycle,
      customCycleDays: String(item.customCycleDays ?? 180),
      autoRenew: item.autoRenew,
    });
    setFormOpen(true);
  };

  const handleSave = () => {
    const name = draft.name.trim();
    if (!name) return;
    const renewalAmount = Math.max(0, Number(draft.renewalAmount) || 0);
    const customDays =
      draft.cycle === 'custom'
        ? Math.max(1, Math.round(Number(draft.customCycleDays) || 365))
        : undefined;

    if (editingId) {
      onChange({
        ...data,
        items: data.items.map((item) =>
          item.id === editingId
            ? {
                ...item,
                name,
                category: draft.category,
                provider: draft.provider.trim(),
                expiryDate: draft.expiryDate || getLocalDateString(),
                renewalAmount,
                currency: draft.currency,
                cycle: draft.cycle,
                customCycleDays: customDays,
                autoRenew: draft.autoRenew,
              }
            : item,
        ),
      });
    } else {
      const nextItem: AssetRenewalItem = {
        id: generateId(),
        name,
        category: draft.category,
        provider: draft.provider.trim(),
        expiryDate: draft.expiryDate || getLocalDateString(),
        renewalAmount,
        currency: draft.currency,
        cycle: draft.cycle,
        customCycleDays: customDays,
        autoRenew: draft.autoRenew,
      };
      onChange({ ...data, items: [...data.items, nextItem] });
    }
    setFormOpen(false);
    setEditingId(null);
  };

  const handleAddCategory = () => {
    const label = newCatLabel.trim();
    if (!label) return;
    const id = `cat_${generateId().slice(0, 8)}`;
    onChange({
      ...data,
      customCategories: [...(data.customCategories ?? []), { id, label }],
    });
    setNewCatLabel('');
  };

  const handleRenameCategory = (id: string, nextLabel: string) => {
    const trimmed = nextLabel.trim();
    if (!trimmed) return;
    const isCustom = (data.customCategories ?? []).some((c) => c.id === id);
    if (isCustom) {
      onChange({
        ...data,
        customCategories: (data.customCategories ?? []).map((c) =>
          c.id === id ? { ...c, label: trimmed } : c,
        ),
        categoryLabelOverrides: {
          ...(data.categoryLabelOverrides ?? {}),
          [id]: trimmed,
        },
      });
    } else {
      onChange({
        ...data,
        categoryLabelOverrides: {
          ...(data.categoryLabelOverrides ?? {}),
          [id]: trimmed,
        },
      });
    }
  };

  const handleDeleteCustomCategory = (id: string) => {
    const nextOverrides = { ...(data.categoryLabelOverrides ?? {}) };
    delete nextOverrides[id];
    onChange({
      ...data,
      customCategories: (data.customCategories ?? []).filter((c) => c.id !== id),
      categoryLabelOverrides: nextOverrides,
      items: data.items.map((item) =>
        item.category === id ? { ...item, category: 'other' } : item,
      ),
    });
  };

  const handleExtendCycle = (item: AssetRenewalItem) => {
    const nextDate = getNextCycleExpiry(
      item.expiryDate,
      item.cycle,
      item.customCycleDays,
    );
    onChange({
      ...data,
      items: data.items.map((cur) =>
        cur.id === item.id ? { ...cur, expiryDate: nextDate } : cur,
      ),
    });
  };

  const handleDelete = (id: string) => {
    onChange({
      ...data,
      items: data.items.filter((item) => item.id !== id),
    });
  };

  return (
    <div className="space-y-3">
      {/* 顶部预警汇总 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {summary.expiredCount + summary.criticalCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--solo-danger-soft)] px-2 py-1 font-medium text-[var(--solo-danger)]">
              <AlertCircle className="h-3 w-3" />
              7 天内 / 逾期 {summary.expiredCount + summary.criticalCount}
            </span>
          ) : null}
          {summary.warningCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--solo-warning-soft)] px-2 py-1 font-medium text-[var(--solo-warning)]">
              <AlertTriangle className="h-3 w-3" />
              30 天内 {summary.warningCount}
            </span>
          ) : null}
          <span className="rounded-md bg-[var(--solo-bg)] px-2 py-1 font-mono text-[var(--solo-text-muted)]">
            近 30 天续费 {formatCurrency(summary.upcomingRenewalCost30Days, summary.baseCurrency)}
          </span>
          {!compact ? (
            <span className="rounded-md bg-[var(--solo-bg)] px-2 py-1 font-mono text-[var(--solo-text-subtle)]">
              预估年支出 {formatCurrency(summary.estimatedAnnualCost, summary.baseCurrency)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCatMgrOpen((v) => !v)}
            title="新增或修改资产分类"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors',
              catMgrOpen
                ? 'border-[var(--solo-accent)] bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]'
                : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]',
            )}
          >
            <Tags className="h-3.5 w-3.5" />
            分类管理
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新增资产
          </button>
        </div>
      </div>

      {/* 手动增改资产分类面板 */}
      {catMgrOpen ? (
        <div className="space-y-2.5 rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-bg)] p-3">
          <div className="text-[11px] font-medium text-[var(--solo-text-muted)]">
            直接修改分类名称或新增自定义分类（失焦自动保存）
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {allCategories.map((cat) => (
              <div key={cat.id} className="flex items-center gap-1.5">
                <input
                  defaultValue={cat.label}
                  onBlur={(e) => {
                    if (e.target.value.trim() && e.target.value.trim() !== cat.label) {
                      handleRenameCategory(cat.id, e.target.value);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="solo-input min-w-0 flex-1 py-1 text-xs"
                />
                {!cat.isBuiltin ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomCategory(cat.id)}
                    title="删除自定义分类（相关资产移至其他）"
                    className="rounded p-1 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              value={newCatLabel}
              onChange={(e) => setNewCatLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newCatLabel.trim()) handleAddCategory();
              }}
              placeholder="输入新分类名（如 存储桶 / 企业邮箱 / 宽带）"
              className="solo-input min-w-0 flex-1 text-xs"
            />
            <button
              type="button"
              disabled={!newCatLabel.trim()}
              onClick={handleAddCategory}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              添加分类
            </button>
          </div>
        </div>
      ) : null}

      {/* 新增 / 编辑表单 */}
      {formOpen ? (
        <div className="space-y-2.5 rounded-xl border border-[var(--solo-accent)]/50 bg-[var(--solo-bg)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={draft.name}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              placeholder="资产名（如 轻量服务器 / mysite.cn）"
              className="solo-input sm:col-span-2"
            />
            <input
              value={draft.provider}
              onChange={(e) =>
                setDraft((p) => ({ ...p, provider: e.target.value }))
              }
              placeholder="服务商（可选）"
              className="solo-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Select
              value={draft.category}
              options={allCategories.map((c) => ({
                value: c.id,
                label: c.label,
              }))}
              onChange={(val) => setDraft((p) => ({ ...p, category: val }))}
              ariaLabel="资产类别"
            />
            <input
              type="date"
              value={draft.expiryDate}
              onChange={(e) =>
                setDraft((p) => ({ ...p, expiryDate: e.target.value }))
              }
              className="solo-input font-mono"
            />
            <input
              type="number"
              min={0}
              value={draft.renewalAmount}
              onChange={(e) =>
                setDraft((p) => ({ ...p, renewalAmount: e.target.value }))
              }
              placeholder="续费金额"
              className="solo-input font-mono"
            />
            <Select
              value={draft.currency}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              onChange={(val) => setDraft((p) => ({ ...p, currency: val }))}
              ariaLabel="续费币种"
            />
            <Select
              value={draft.cycle}
              options={CYCLE_KEYS.map((key) => ({
                value: key,
                label: RENEWAL_CYCLE_LABELS[key],
              }))}
              onChange={(val) => setDraft((p) => ({ ...p, cycle: val }))}
              ariaLabel="续费周期"
            />
          </div>

          {draft.cycle === 'custom' ? (
            <div className="flex items-center gap-2 text-xs text-[var(--solo-text-muted)]">
              <span>自定义续费周期天数：</span>
              <input
                type="number"
                min={1}
                max={36500}
                value={draft.customCycleDays}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, customCycleDays: e.target.value }))
                }
                className="solo-input w-24 text-center font-mono"
              />
              <span>天</span>
            </div>
          ) : null}

          <div className="flex items-center justify-between">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--solo-text-muted)]">
              <input
                type="checkbox"
                checked={draft.autoRenew}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, autoRenew: e.target.checked }))
                }
                className="accent-[var(--solo-accent)]"
              />
              已开启自动续费
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                }}
                className="rounded-lg border border-[var(--solo-border)] px-3 py-1 text-xs text-[var(--solo-text-muted)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!draft.name.trim()}
                onClick={handleSave}
                className="rounded-lg bg-[var(--solo-accent)] px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
              >
                {editingId ? '保存修改' : '添加资产'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 资产列表（按紧迫度升序） */}
      {evaluated.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-3 py-6 text-center text-xs text-[var(--solo-text-subtle)]">
          添加域名、服务器、AI 订阅、API 额度或 SaaS 订阅，避免意外停服
        </div>
      ) : (
        <div className="space-y-1.5">
          {evaluated.map(({ item, daysRemaining, urgency }) => {
            const isRed = urgency === 'expired' || urgency === 'critical';
            const isYellow = urgency === 'warning';
            const dayText =
              daysRemaining < 0
                ? `已逾期 ${Math.abs(daysRemaining)} 天`
                : daysRemaining === 0
                  ? '今日到期'
                  : `剩 ${daysRemaining} 天`;

            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors',
                  isRed
                    ? 'border-[var(--solo-danger)]/50 bg-[var(--solo-danger-soft)]'
                    : isYellow
                      ? 'border-[var(--solo-warning)]/50 bg-[var(--solo-warning-soft)]'
                      : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)]',
                )}
              >
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-[var(--solo-text)]">
                      {item.name}
                    </span>
                    <span className="rounded bg-[var(--solo-bg)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-muted)]">
                      {resolveAssetCategoryLabel(item.category, data)}
                    </span>
                    {item.autoRenew ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--solo-success-soft)] px-1.5 py-0.5 text-[10px] text-[var(--solo-success)]">
                        <ShieldCheck className="h-2.5 w-2.5" />
                        自动续费
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--solo-text-subtle)]">
                    {item.provider ? `${item.provider} · ` : ''}到期 {item.expiryDate} ·{' '}
                    {formatRenewalCycleLabel(item.cycle, item.customCycleDays)}
                  </div>
                </button>

                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold',
                      isRed
                        ? 'bg-[var(--solo-danger)]/15 text-[var(--solo-danger)]'
                        : isYellow
                          ? 'bg-[var(--solo-warning)]/15 text-[var(--solo-warning)]'
                          : 'bg-[var(--solo-bg)] text-[var(--solo-success)]',
                    )}
                  >
                    {dayText}
                  </span>

                  <span className="w-16 text-right font-mono text-xs font-medium text-[var(--solo-text)]">
                    {formatCurrency(item.renewalAmount, item.currency)}
                  </span>

                  {item.cycle !== 'one_time' ? (
                    <button
                      type="button"
                      onClick={() => handleExtendCycle(item)}
                      title="已续费：到期日顺延一个周期"
                      className="rounded-md border border-[var(--solo-border)] bg-[var(--solo-surface)] p-1 text-[var(--solo-text-muted)] hover:border-[var(--solo-accent)] hover:text-[var(--solo-accent)]"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    title="删除资产"
                    className="rounded p-1 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
