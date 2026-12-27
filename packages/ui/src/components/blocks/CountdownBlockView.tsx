import { useMemo, useState } from 'react';
import { Hourglass, Plus, Trash2 } from 'lucide-react';
import {
  addDays,
  calculateDaysUntilExpiry,
  generateId,
  getLocalDateString,
  type CountdownBlockData,
  type CountdownItem,
} from '@brickdesk/core';
import { cn } from '../../utils/cn.js';

export interface CountdownBlockViewProps {
  data: CountdownBlockData;
  referenceDate?: string;
  onChange: (next: CountdownBlockData) => void;
}

export function CountdownBlockView({
  data,
  referenceDate,
  onChange,
}: CountdownBlockViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [targetDate, setTargetDate] = useState(
    addDays(getLocalDateString(), 14),
  );
  const [tag, setTag] = useState('');

  const sortedItems = useMemo(
    () =>
      data.items
        .map((item) => ({
          item,
          days: calculateDaysUntilExpiry(item.targetDate, referenceDate),
        }))
        .sort((a, b) => a.days - b.days),
    [data.items, referenceDate],
  );

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setTargetDate(addDays(getLocalDateString(), 14));
    setTag('');
    setFormOpen(true);
  };

  const openEdit = (item: CountdownItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setTargetDate(item.targetDate);
    setTag(item.tag ?? '');
    setFormOpen(true);
  };

  const handleSave = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle || !targetDate) return;
    const cleanTag = tag.trim() || undefined;
    if (editingId) {
      onChange({
        items: data.items.map((item) =>
          item.id === editingId
            ? { ...item, title: cleanTitle, targetDate, tag: cleanTag }
            : item,
        ),
      });
    } else {
      onChange({
        items: [
          ...data.items,
          { id: generateId(), title: cleanTitle, targetDate, tag: cleanTag },
        ],
      });
    }
    setFormOpen(false);
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    onChange({
      items: data.items.filter((item) => item.id !== id),
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--solo-text-subtle)]">
          共 {data.items.length} 个重要节点
        </span>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          新增节点
        </button>
      </div>

      {formOpen ? (
        <div className="space-y-2 rounded-xl border border-[var(--solo-accent)]/50 bg-[var(--solo-bg)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="事件（如 V2.0 正式发布）"
              className="solo-input text-xs"
            />
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="solo-input text-xs"
            />
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="标签（可选，如 交付）"
              className="solo-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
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
              disabled={!title.trim() || !targetDate}
              onClick={handleSave}
              className="rounded-lg bg-[var(--solo-accent)] px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            >
              {editingId ? '保存' : '添加'}
            </button>
          </div>
        </div>
      ) : null}

      {sortedItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-3 py-6 text-center text-xs text-[var(--solo-text-subtle)]">
          记录产品上线、客户交付、账单结算与年审等关键倒计时
        </div>
      ) : (
        <div className="space-y-1.5">
          {sortedItems.map(({ item, days }) => {
            const isPast = days < 0;
            const isSoon = days >= 0 && days <= 7;
            const isWarn = days > 7 && days <= 30;
            const text = isPast
              ? `已过 ${Math.abs(days)} 天`
              : days === 0
                ? '就是今天'
                : `剩 ${days} 天`;

            return (
              <div
                key={item.id}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg border px-3 py-2',
                  isPast || isSoon
                    ? 'border-[var(--solo-danger)]/40 bg-[var(--solo-danger-soft)]'
                    : isWarn
                      ? 'border-[var(--solo-warning)]/40 bg-[var(--solo-warning-soft)]'
                      : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)]',
                )}
              >
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Hourglass
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      isPast || isSoon
                        ? 'text-[var(--solo-danger)]'
                        : isWarn
                          ? 'text-[var(--solo-warning)]'
                          : 'text-[var(--solo-accent)]',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-[var(--solo-text)]">
                        {item.title}
                      </span>
                      {item.tag ? (
                        <span className="shrink-0 rounded bg-[var(--solo-bg)] px-1 py-0.5 text-[10px] text-[var(--solo-text-subtle)]">
                          {item.tag}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10.5px] text-[var(--solo-text-subtle)]">
                      目标日期 {item.targetDate}
                    </div>
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[11px] font-semibold',
                      isPast || isSoon
                        ? 'bg-[var(--solo-danger)]/15 text-[var(--solo-danger)]'
                        : isWarn
                          ? 'bg-[var(--solo-warning)]/15 text-[var(--solo-warning)]'
                          : 'bg-[var(--solo-bg)] text-[var(--solo-text)]',
                    )}
                  >
                    {text}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    title="删除节点"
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
