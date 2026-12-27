import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  LayoutGrid,
  List,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  PROJECT_STAGE_LABELS,
  PROJECT_STAGE_ORDER,
  calculateProjectBalance,
  formatCurrency,
  generateId,
  getLocalDateString,
  isProjectBalanceHighlight,
  summarizeProjectPipeline,
  type CurrencyCode,
  type ProjectPipelineBlockData,
  type ProjectPipelineItem,
  type ProjectStage,
} from '@brickdesk/core';
import { Select } from '../Select.js';
import { cn } from '../../utils/cn.js';

export interface ProjectPipelineBlockViewProps {
  data: ProjectPipelineBlockData;
  compact?: boolean;
  exchangeRates?: Record<CurrencyCode, number>;
  onChange: (next: ProjectPipelineBlockData) => void;
}

const CURRENCY_OPTIONS: readonly CurrencyCode[] = [
  'CNY',
  'USD',
  'HKD',
  'EUR',
  'JPY',
];

interface DraftProject {
  projectName: string;
  clientName: string;
  stage: ProjectStage;
  currency: CurrencyCode;
  totalAmount: string;
  depositPaid: string;
  dueDate: string;
  notes: string;
}

function createEmptyDraft(currency: CurrencyCode): DraftProject {
  return {
    projectName: '',
    clientName: '',
    stage: 'communicating',
    currency,
    totalAmount: '',
    depositPaid: '0',
    dueDate: getLocalDateString(),
    notes: '',
  };
}

export function ProjectPipelineBlockView({
  data,
  compact = false,
  exchangeRates,
  onChange,
}: ProjectPipelineBlockViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftProject>(() =>
    createEmptyDraft(data.defaultCurrency),
  );

  const effectiveView = compact ? 'list' : data.viewMode;
  const summary = summarizeProjectPipeline(data.items, {
    baseCurrency: data.defaultCurrency,
    exchangeRates,
  });

  const openCreate = () => {
    setEditingId(null);
    setDraft(createEmptyDraft(data.defaultCurrency));
    setFormOpen(true);
  };

  const openEdit = (item: ProjectPipelineItem) => {
    setEditingId(item.id);
    setDraft({
      projectName: item.projectName,
      clientName: item.clientName,
      stage: item.stage,
      currency: item.currency,
      totalAmount: String(item.totalAmount),
      depositPaid: String(item.depositPaid),
      dueDate: item.dueDate,
      notes: item.notes ?? '',
    });
    setFormOpen(true);
  };

  const handleSave = () => {
    const projectName = draft.projectName.trim();
    if (!projectName) return;
    const totalAmount = Math.max(0, Number(draft.totalAmount) || 0);
    const depositPaid = Math.max(0, Number(draft.depositPaid) || 0);
    const nowIso = new Date().toISOString();

    if (editingId) {
      onChange({
        ...data,
        items: data.items.map((item) =>
          item.id === editingId
            ? {
                ...item,
                projectName,
                clientName: draft.clientName.trim() || '未填客户',
                stage: draft.stage,
                currency: draft.currency,
                totalAmount,
                depositPaid,
                dueDate: draft.dueDate || getLocalDateString(),
                notes: draft.notes.trim(),
                updatedAt: nowIso,
              }
            : item,
        ),
      });
    } else {
      const nextItem: ProjectPipelineItem = {
        id: generateId(),
        projectName,
        clientName: draft.clientName.trim() || '未填客户',
        stage: draft.stage,
        currency: draft.currency,
        totalAmount,
        depositPaid,
        dueDate: draft.dueDate || getLocalDateString(),
        notes: draft.notes.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      onChange({ ...data, items: [nextItem, ...data.items] });
    }
    setFormOpen(false);
    setEditingId(null);
  };

  const handleAdvanceStage = (item: ProjectPipelineItem) => {
    const idx = PROJECT_STAGE_ORDER.indexOf(item.stage);
    const nextStage = PROJECT_STAGE_ORDER[idx + 1];
    if (!nextStage) return;
    onChange({
      ...data,
      items: data.items.map((cur) =>
        cur.id === item.id
          ? {
              ...cur,
              stage: nextStage,
              depositPaid:
                nextStage === 'completed' ? cur.totalAmount : cur.depositPaid,
              updatedAt: new Date().toISOString(),
            }
          : cur,
      ),
    });
  };

  const handleSettleBalance = (item: ProjectPipelineItem) => {
    onChange({
      ...data,
      items: data.items.map((cur) =>
        cur.id === item.id
          ? {
              ...cur,
              depositPaid: cur.totalAmount,
              stage: 'completed',
              updatedAt: new Date().toISOString(),
            }
          : cur,
      ),
    });
  };

  const handleDelete = (id: string) => {
    onChange({
      ...data,
      items: data.items.filter((item) => item.id !== id),
    });
  };

  const renderProjectCard = (item: ProjectPipelineItem) => {
    const balance = calculateProjectBalance(item);
    const highlight = isProjectBalanceHighlight(item);
    const isLastStage = item.stage === 'completed';

    return (
      <div
        key={item.id}
        className={cn(
          'space-y-2 rounded-lg border p-2.5 transition-colors',
          highlight && item.stage === 'awaiting_balance'
            ? 'border-[var(--solo-warning)]/60 bg-[var(--solo-warning-soft)]'
            : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] hover:border-[var(--solo-border-strong)]',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => openEdit(item)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="truncate text-xs font-semibold text-[var(--solo-text)]">
              {item.projectName}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[var(--solo-text-subtle)]">
              {item.clientName} · 截止 {item.dueDate}
            </div>
          </button>
          <button
            type="button"
            onClick={() => handleDelete(item.id)}
            title="删除项目"
            className="rounded p-1 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)]"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px]">
          <span className="text-[var(--solo-text-muted)]">
            总额 {formatCurrency(item.totalAmount, item.currency)}
          </span>
          <span
            className={cn(
              'rounded px-1.5 py-0.5 font-medium',
              balance > 0 && item.stage !== 'completed'
                ? 'bg-[var(--solo-warning-soft)] text-[var(--solo-warning)]'
                : 'bg-[var(--solo-success-soft)] text-[var(--solo-success)]',
            )}
          >
            {balance > 0 && item.stage !== 'completed'
              ? `尾款 ${formatCurrency(balance, item.currency)}`
              : '已结清'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 pt-0.5">
          {!isLastStage ? (
            <button
              type="button"
              onClick={() => handleAdvanceStage(item)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[var(--solo-border)] bg-[var(--solo-surface)] px-2 py-1 text-[10px] font-medium text-[var(--solo-text)] hover:border-[var(--solo-accent)] hover:text-[var(--solo-accent)]"
            >
              推进
              <ArrowRight className="h-2.5 w-2.5" />
            </button>
          ) : null}
          {balance > 0 && !isLastStage ? (
            <button
              type="button"
              onClick={() => handleSettleBalance(item)}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--solo-success-soft)] px-2 py-1 text-[10px] font-medium text-[var(--solo-success)] hover:opacity-90"
            >
              <CheckCircle2 className="h-2.5 w-2.5" />
              收齐
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* 汇总条与工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-[var(--solo-bg)] px-2 py-1 font-mono text-[var(--solo-text-muted)]">
            合同 {formatCurrency(summary.totalContractAmount, summary.baseCurrency)}
          </span>
          <span className="rounded-md bg-[var(--solo-bg)] px-2 py-1 font-mono text-[var(--solo-text-muted)]">
            已收 {formatCurrency(summary.totalDepositPaid, summary.baseCurrency)}
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono font-semibold',
              summary.totalPendingBalance > 0
                ? 'bg-[var(--solo-warning-soft)] text-[var(--solo-warning)]'
                : 'bg-[var(--solo-success-soft)] text-[var(--solo-success)]',
            )}
          >
            {summary.totalPendingBalance > 0 ? (
              <AlertTriangle className="h-3 w-3" />
            ) : null}
            待收尾款 {formatCurrency(summary.totalPendingBalance, summary.baseCurrency)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!compact ? (
            <div className="inline-flex rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-0.5">
              <button
                type="button"
                onClick={() => onChange({ ...data, viewMode: 'board' })}
                title="看板视图"
                className={cn(
                  'rounded-md p-1',
                  data.viewMode === 'board'
                    ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                    : 'text-[var(--solo-text-subtle)]',
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...data, viewMode: 'list' })}
                title="列表视图"
                className={cn(
                  'rounded-md p-1',
                  data.viewMode === 'list'
                    ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                    : 'text-[var(--solo-text-subtle)]',
                )}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新建项目
          </button>
        </div>
      </div>

      {/* 新建 / 编辑表单 */}
      {formOpen ? (
        <div className="space-y-2.5 rounded-xl border border-[var(--solo-accent)]/50 bg-[var(--solo-bg)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={draft.projectName}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, projectName: e.target.value }))
              }
              placeholder="项目名称（如 企业官网重构）"
              className="solo-input"
            />
            <input
              value={draft.clientName}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, clientName: e.target.value }))
              }
              placeholder="客户名称"
              className="solo-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Select
              value={draft.stage}
              options={PROJECT_STAGE_ORDER.map((stage) => ({
                value: stage,
                label: PROJECT_STAGE_LABELS[stage],
              }))}
              onChange={(val) =>
                setDraft((prev) => ({ ...prev, stage: val }))
              }
              ariaLabel="项目阶段"
            />
            <Select
              value={draft.currency}
              options={CURRENCY_OPTIONS.map((code) => ({
                value: code,
                label: code,
              }))}
              onChange={(val) =>
                setDraft((prev) => ({ ...prev, currency: val }))
              }
              ariaLabel="结算币种"
            />
            <input
              type="number"
              min={0}
              value={draft.totalAmount}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, totalAmount: e.target.value }))
              }
              placeholder="总金额"
              className="solo-input font-mono"
            />
            <input
              type="number"
              min={0}
              value={draft.depositPaid}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, depositPaid: e.target.value }))
              }
              placeholder="已付定金"
              className="solo-input font-mono"
            />
            <input
              type="date"
              value={draft.dueDate}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, dueDate: e.target.value }))
              }
              className="solo-input font-mono"
            />
          </div>

          <input
            value={draft.notes}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, notes: e.target.value }))
            }
            placeholder="备注（可选：合同节点、交付要求）"
            className="solo-input"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
              className="rounded-lg border border-[var(--solo-border)] px-3 py-1 text-xs text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!draft.projectName.trim()}
              className="rounded-lg bg-[var(--solo-accent)] px-3 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {editingId ? '保存修改' : '添加项目'}
            </button>
          </div>
        </div>
      ) : null}

      {/* 看板 / 列表渲染 */}
      {effectiveView === 'board' ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          {PROJECT_STAGE_ORDER.map((stage) => {
            const items = data.items.filter((item) => item.stage === stage);
            return (
              <div
                key={stage}
                className="flex flex-col gap-2 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      stage === 'awaiting_balance'
                        ? 'text-[var(--solo-warning)]'
                        : stage === 'completed'
                          ? 'text-[var(--solo-success)]'
                          : 'text-[var(--solo-text-muted)]',
                    )}
                  >
                    {PROJECT_STAGE_LABELS[stage]}
                  </span>
                  <span className="rounded bg-[var(--solo-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--solo-text-subtle)]">
                    {items.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {items.length > 0 ? (
                    items.map(renderProjectCard)
                  ) : (
                    <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-2 py-4 text-center text-[11px] text-[var(--solo-text-subtle)]">
                      空
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-3 py-6 text-center text-xs text-[var(--solo-text-subtle)]">
          暂无接单项目，点击右上角“新建项目”开始跟踪定金与尾款
        </div>
      ) : (
        <div className="space-y-2">
          {data.items.map((item) => {
            const balance = calculateProjectBalance(item);
            const highlight = isProjectBalanceHighlight(item);
            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2',
                  highlight && item.stage === 'awaiting_balance'
                    ? 'border-[var(--solo-warning)]/60 bg-[var(--solo-warning-soft)]'
                    : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)]',
                )}
              >
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-[var(--solo-text)]">
                      {item.projectName}
                    </span>
                    <span className="shrink-0 rounded bg-[var(--solo-bg)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-muted)]">
                      {PROJECT_STAGE_LABELS[item.stage]}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--solo-text-subtle)]">
                    {item.clientName} · 截止 {item.dueDate}
                  </div>
                </button>

                <div className="flex items-center gap-2">
                  <div className="text-right font-mono text-xs">
                    <div className="text-[var(--solo-text-muted)]">
                      {formatCurrency(item.totalAmount, item.currency)}
                    </div>
                    <div
                      className={cn(
                        'text-[11px] font-semibold',
                        balance > 0 && item.stage !== 'completed'
                          ? 'text-[var(--solo-warning)]'
                          : 'text-[var(--solo-success)]',
                      )}
                    >
                      {balance > 0 && item.stage !== 'completed'
                        ? `待收 ${formatCurrency(balance, item.currency)}`
                        : '已结清'}
                    </div>
                  </div>
                  {balance > 0 && item.stage !== 'completed' ? (
                    <button
                      type="button"
                      onClick={() => handleSettleBalance(item)}
                      className="rounded-md bg-[var(--solo-success-soft)] px-2 py-1 text-[10px] font-medium text-[var(--solo-success)]"
                    >
                      收齐
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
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
