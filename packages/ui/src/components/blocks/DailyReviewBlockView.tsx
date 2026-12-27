import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import {
  generateId,
  type DailyReviewBlockData,
  type DailyReviewMood,
} from '@brickdesk/core';
import { cn } from '../../utils/cn.js';

export interface DailyReviewBlockViewProps {
  data: DailyReviewBlockData;
  compact?: boolean;
  onChange: (next: DailyReviewBlockData) => void;
}

const MOOD_OPTIONS: Array<{ value: DailyReviewMood; label: string; emoji: string }> = [
  { value: 'great', label: '超棒', emoji: '🔥' },
  { value: 'good', label: '不错', emoji: '😊' },
  { value: 'neutral', label: '平淡', emoji: '😐' },
  { value: 'tired', label: '疲惫', emoji: '😮‍💨' },
  { value: 'bad', label: '低迷', emoji: '🌧️' },
];

export function DailyReviewBlockView({
  data,
  compact = false,
  onChange,
}: DailyReviewBlockViewProps) {
  const [newHabit, setNewHabit] = useState('');

  const completed = data.habits.filter((h) => h.checked).length;
  const total = data.habits.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  const handleToggle = (id: string) => {
    onChange({
      ...data,
      habits: data.habits.map((h) =>
        h.id === id ? { ...h, checked: !h.checked } : h,
      ),
    });
  };

  const handleAddHabit = () => {
    const label = newHabit.trim();
    if (!label) return;
    onChange({
      ...data,
      habits: [
        ...data.habits,
        { id: generateId(), label, checked: false },
      ],
    });
    setNewHabit('');
  };

  const handleDeleteHabit = (id: string) => {
    onChange({
      ...data,
      habits: data.habits.filter((h) => h.id !== id),
    });
  };

  return (
    <div className="space-y-3">
      {/* 打卡进度条 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--solo-text-subtle)]">
          <span>
            习惯打卡 {completed} / {total}
          </span>
          <span className="font-mono font-medium text-[var(--solo-success)]">
            {percent}%
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--solo-bg)]">
          <div
            className="h-full rounded-full bg-[var(--solo-success)] transition-all duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* 习惯打卡项 */}
      <div
        className={cn(
          'grid gap-2',
          compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3',
        )}
      >
        {data.habits.map((habit) => (
          <div
            key={habit.id}
            className={cn(
              'group/habit flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors',
              habit.checked
                ? 'border-[var(--solo-success)]/50 bg-[var(--solo-success-soft)]'
                : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] hover:border-[var(--solo-border-strong)]',
            )}
          >
            <button
              type="button"
              onClick={() => handleToggle(habit.id)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span
                className={cn(
                  'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                  habit.checked
                    ? 'border-[var(--solo-success)] bg-[var(--solo-success)] text-white'
                    : 'border-[var(--solo-border-strong)] bg-[var(--solo-bg)]',
                )}
              >
                {habit.checked ? <Check className="h-3 w-3" /> : null}
              </span>
              <span
                className={cn(
                  'truncate text-xs font-medium',
                  habit.checked
                    ? 'text-[var(--solo-success)]'
                    : 'text-[var(--solo-text)]',
                )}
              >
                {habit.label}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleDeleteHabit(habit.id)}
              title="移除习惯"
              className="rounded p-0.5 text-[var(--solo-text-subtle)] opacity-0 transition-opacity hover:text-[var(--solo-danger)] group-hover/habit:opacity-100"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      {/* 添加自定义习惯 */}
      <div className="flex items-center gap-2">
        <input
          value={newHabit}
          onChange={(e) => setNewHabit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newHabit.trim()) {
              handleAddHabit();
            }
          }}
          placeholder="新增习惯打卡项（如 阅读 20 分钟）"
          className="solo-input h-8 text-xs"
        />
        <button
          type="button"
          disabled={!newHabit.trim()}
          onClick={handleAddHabit}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] px-2.5 text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)] disabled:opacity-45"
        >
          <Plus className="h-3 w-3" />
          新增
        </button>
      </div>

      {/* 心情与一句话总结 */}
      <div className="space-y-2 border-t border-[var(--solo-border)] pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-[var(--solo-text-subtle)]">
            今日状态
          </span>
          {MOOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange({ ...data, mood: opt.value })}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                data.mood === opt.value
                  ? 'border-[var(--solo-accent)] bg-[var(--solo-accent-soft)] font-medium text-[var(--solo-text)]'
                  : 'border-[var(--solo-border)] bg-[var(--solo-bg)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)]',
              )}
            >
              <span>{opt.emoji}</span>
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <input
          value={data.summary}
          onChange={(e) => onChange({ ...data, summary: e.target.value })}
          placeholder="一句话今日总结：今天做成了哪件最关键的事？"
          className="solo-input text-xs"
        />
      </div>
    </div>
  );
}
