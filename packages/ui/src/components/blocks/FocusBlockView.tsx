import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  MAX_FOCUS_TASKS,
  addFocusTask,
  formatDurationSeconds,
  summarizeFocusBlock,
  type FocusBlockData,
  type FocusTimerMode,
} from '@brickdesk/core';
import { cn } from '../../utils/cn.js';

export interface FocusBlockViewProps {
  data: FocusBlockData;
  compact?: boolean;
  onChange: (next: FocusBlockData) => void;
}

const POMODORO_PRESETS = [15, 25, 45] as const;

export function FocusBlockView({
  data,
  compact = false,
  onChange,
}: FocusBlockViewProps) {
  const [newTitle, setNewTitle] = useState('');
  const [estimatedMin, setEstimatedMin] = useState('25');
  const [error, setError] = useState<string | null>(null);

  const summary = summarizeFocusBlock(data);
  const { timer } = data;
  const isFull = data.tasks.length >= MAX_FOCUS_TASKS;
  const activeTask =
    data.tasks.find((task) => task.id === timer.activeTaskId) ?? null;

  // 本地每秒驱动计时器显示，暂停/保存/完成时回写持久化状态
  const [tickSeconds, setTickSeconds] = useState<number>(() => {
    if (timer.mode === 'pomodoro') {
      return timer.remainingSeconds;
    }
    return timer.elapsedSeconds;
  });

  useEffect(() => {
    if (timer.status !== 'running' || !timer.startedAt) {
      setTickSeconds(
        timer.mode === 'pomodoro' ? timer.remainingSeconds : timer.elapsedSeconds,
      );
      return;
    }

    const startMs = Date.parse(timer.startedAt);
    const computeDisplay = () => {
      const delta = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      if (timer.mode === 'pomodoro') {
        return Math.max(0, timer.remainingSeconds - delta);
      }
      return timer.elapsedSeconds + delta;
    };

    setTickSeconds(computeDisplay());
    const id = setInterval(() => {
      const next = computeDisplay();
      setTickSeconds(next);
      if (timer.mode === 'pomodoro' && next === 0) {
        const added = Math.max(0, timer.remainingSeconds);
        const updatedTasks = data.tasks.map((task) =>
          task.id === timer.activeTaskId
            ? { ...task, trackedSeconds: task.trackedSeconds + added }
            : task,
        );
        onChange({
          tasks: updatedTasks,
          timer: {
            ...timer,
            status: 'completed',
            remainingSeconds: 0,
            startedAt: null,
          },
        });
      }
    }, 1000);

    return () => clearInterval(id);
  }, [data.tasks, onChange, timer]);

  const getRunningDelta = (): number => {
    if (timer.status !== 'running' || !timer.startedAt) {
      return 0;
    }
    return Math.max(0, Math.floor((Date.now() - Date.parse(timer.startedAt)) / 1000));
  };

  const handleAddTask = () => {
    setError(null);
    try {
      const minutes = Number(estimatedMin);
      const next = addFocusTask(
        data,
        newTitle,
        Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : undefined,
      );
      onChange(next);
      setNewTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加任务失败');
    }
  };

  const handleToggleTask = (taskId: string) => {
    onChange({
      ...data,
      tasks: data.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              completed: !task.completed,
              completedAt: !task.completed ? new Date().toISOString() : null,
            }
          : task,
      ),
    });
  };

  const handleDeleteTask = (taskId: string) => {
    const remaining = data.tasks.filter((task) => task.id !== taskId);
    onChange({
      ...data,
      tasks: remaining,
      timer: {
        ...timer,
        activeTaskId:
          timer.activeTaskId === taskId
            ? (remaining[0]?.id ?? null)
            : timer.activeTaskId,
      },
    });
  };

  const handleSwitchMode = (mode: FocusTimerMode) => {
    if (mode === timer.mode) return;
    onChange({
      ...data,
      timer: {
        ...timer,
        mode,
        status: 'idle',
        remainingSeconds: timer.pomodoroDurationMinutes * 60,
        elapsedSeconds: 0,
        startedAt: null,
      },
    });
  };

  const handleSelectPreset = (minutes: number) => {
    onChange({
      ...data,
      timer: {
        ...timer,
        mode: 'pomodoro',
        status: 'idle',
        pomodoroDurationMinutes: minutes,
        remainingSeconds: minutes * 60,
        startedAt: null,
      },
    });
  };

  const handleStartPause = () => {
    if (timer.status === 'running') {
      const delta = getRunningDelta();
      const updatedTasks =
        timer.activeTaskId && delta > 0
          ? data.tasks.map((task) =>
              task.id === timer.activeTaskId
                ? { ...task, trackedSeconds: task.trackedSeconds + delta }
                : task,
            )
          : data.tasks;

      onChange({
        tasks: updatedTasks,
        timer: {
          ...timer,
          status: 'paused',
          remainingSeconds:
            timer.mode === 'pomodoro'
              ? Math.max(0, timer.remainingSeconds - delta)
              : timer.remainingSeconds,
          elapsedSeconds:
            timer.mode === 'stopwatch'
              ? timer.elapsedSeconds + delta
              : timer.elapsedSeconds,
          startedAt: null,
        },
      });
      return;
    }

    const baseRemaining =
      timer.mode === 'pomodoro' && timer.remainingSeconds <= 0
        ? timer.pomodoroDurationMinutes * 60
        : timer.remainingSeconds;

    onChange({
      ...data,
      timer: {
        ...timer,
        status: 'running',
        remainingSeconds: baseRemaining,
        startedAt: new Date().toISOString(),
      },
    });
  };

  const handleReset = () => {
    onChange({
      ...data,
      timer: {
        ...timer,
        status: 'idle',
        remainingSeconds: timer.pomodoroDurationMinutes * 60,
        elapsedSeconds: 0,
        startedAt: null,
      },
    });
  };

  const handleSaveSession = () => {
    const delta = getRunningDelta();
    const sessionSeconds =
      timer.mode === 'pomodoro'
        ? Math.max(0, timer.pomodoroDurationMinutes * 60 - tickSeconds)
        : tickSeconds;

    if (sessionSeconds <= 0 && delta <= 0) {
      return;
    }

    // 运行中已累计到 task 的部分只加未保存的 delta，避免重复累加
    const addSeconds = timer.status === 'running' ? delta : 0;

    const updatedTasks = data.tasks.map((task) =>
      task.id === timer.activeTaskId
        ? { ...task, trackedSeconds: task.trackedSeconds + addSeconds }
        : task,
    );

    onChange({
      tasks: updatedTasks,
      timer: {
        ...timer,
        status: 'idle',
        remainingSeconds: timer.pomodoroDurationMinutes * 60,
        elapsedSeconds: 0,
        startedAt: null,
      },
    });
  };

  return (
    <div className={cn('space-y-4', compact && 'space-y-3')}>
      {/* 计时器面板 */}
      <div
        className={cn(
          'flex flex-col gap-3 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3.5',
          !compact && 'sm:flex-row sm:items-center sm:justify-between',
        )}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] p-0.5">
              <button
                type="button"
                onClick={() => handleSwitchMode('pomodoro')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                  timer.mode === 'pomodoro'
                    ? 'bg-[var(--solo-accent)] text-white'
                    : 'text-[var(--solo-text-muted)] hover:text-[var(--solo-text)]',
                )}
              >
                番茄钟
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('stopwatch')}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                  timer.mode === 'stopwatch'
                    ? 'bg-[var(--solo-accent)] text-white'
                    : 'text-[var(--solo-text-muted)] hover:text-[var(--solo-text)]',
                )}
              >
                正计时
              </button>
            </div>

            {timer.mode === 'pomodoro' ? (
              <div className="flex items-center gap-1">
                {POMODORO_PRESETS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => handleSelectPreset(minutes)}
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                      timer.pomodoroDurationMinutes === minutes
                        ? 'bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]'
                        : 'text-[var(--solo-text-subtle)] hover:bg-[var(--solo-surface-hover)]',
                    )}
                  >
                    {minutes}m
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex items-baseline gap-2.5">
            <span
              className={cn(
                'font-mono font-semibold tracking-tight tabular-nums text-[var(--solo-text)]',
                compact ? 'text-2xl' : 'text-3xl',
              )}
            >
              {formatDurationSeconds(tickSeconds)}
            </span>
            <span className="truncate text-xs text-[var(--solo-text-subtle)]">
              {activeTask ? `绑定：${activeTask.title}` : '未绑定任务'}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleStartPause}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
          >
            {timer.status === 'running' ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                暂停记入
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                {timer.status === 'paused' ? '继续' : '开始专注'}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSaveSession}
            title="结算本次时长并归零"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
          >
            <Save className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="重置计时器"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface)] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 聚焦任务列表（严格上限 3 个） */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[var(--solo-text-subtle)]">
          <span>
            核心任务（已选 {summary.totalTasks} / {MAX_FOCUS_TASKS}）
          </span>
          <span className="font-mono">
            完成 {summary.completedTasks}/{summary.totalTasks} · 累计{' '}
            {formatDurationSeconds(summary.totalTrackedSeconds)}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          {data.tasks.map((task, idx) => {
            const isTarget = timer.activeTaskId === task.id;
            return (
              <div
                key={task.id}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors',
                  isTarget
                    ? 'border-[var(--solo-accent)]/60 bg-[var(--solo-accent-soft)]'
                    : 'border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] hover:border-[var(--solo-border-strong)]',
                )}
              >
                <button
                  type="button"
                  onClick={() => handleToggleTask(task.id)}
                  aria-label={task.completed ? '标记未完成' : '标记完成'}
                  className={cn(
                    'inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors',
                    task.completed
                      ? 'border-[var(--solo-success)] bg-[var(--solo-success)] text-white'
                      : 'border-[var(--solo-border-strong)] bg-[var(--solo-bg)] hover:border-[var(--solo-accent)]',
                  )}
                >
                  {task.completed ? <Check className="h-3 w-3" /> : null}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...data,
                      timer: { ...timer, activeTaskId: task.id },
                    })
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="shrink-0 font-mono text-[10px] text-[var(--solo-text-subtle)]">
                    0{idx + 1}
                  </span>
                  <span
                    className={cn(
                      'truncate text-sm',
                      task.completed
                        ? 'text-[var(--solo-text-subtle)] line-through'
                        : 'text-[var(--solo-text)]',
                    )}
                  >
                    {task.title}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded bg-[var(--solo-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--solo-text-muted)]">
                    <Clock className="h-2.5 w-2.5" />
                    {formatDurationSeconds(task.trackedSeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    title="移除任务"
                    className="rounded p-1 text-[var(--solo-text-subtle)] hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}

          {data.tasks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-3 py-4 text-center text-xs text-[var(--solo-text-subtle)]">
              今天只选最重要的 3 件事，清空杂念先干一件
            </div>
          ) : null}
        </div>

        {/* 新增聚焦任务 */}
        <div className="flex items-center gap-2 pt-1">
          <input
            value={newTitle}
            disabled={isFull}
            onChange={(e) => {
              setNewTitle(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isFull && newTitle.trim()) {
                handleAddTask();
              }
            }}
            placeholder={
              isFull
                ? '已达 3 个任务上限，请先聚焦完成或移除现有任务'
                : '添加今天必须推进的核心任务（回车确认）'
            }
            className="solo-input min-w-0 flex-1 disabled:cursor-not-allowed disabled:opacity-60"
          />
          {!compact ? (
            <input
              type="number"
              min={5}
              max={240}
              disabled={isFull}
              value={estimatedMin}
              onChange={(e) => setEstimatedMin(e.target.value)}
              title="预计耗时（分钟）"
              className="solo-input hidden w-16 shrink-0 text-center font-mono disabled:opacity-60 sm:block"
            />
          ) : null}
          <button
            type="button"
            disabled={isFull || !newTitle.trim()}
            onClick={handleAddTask}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-3 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            添加
          </button>
        </div>
        {error ? (
          <p className="text-xs text-[var(--solo-danger)]">{error}</p>
        ) : null}
      </div>
    </div>
  );
}
