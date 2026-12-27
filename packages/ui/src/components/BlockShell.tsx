import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  GripVertical,
  Plus,
  RectangleHorizontal,
  Trash2,
} from 'lucide-react';
import type { BrickBlock } from '@brickdesk/core';
import { cn } from '../utils/cn.js';

export interface BlockShellProps {
  block: BrickBlock;
  icon: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  dragHandleProps?: HTMLAttributes<HTMLButtonElement>;
  isDragging?: boolean;
  highlighted?: boolean;
  span?: 'full' | 'half';
  onToggleCollapse: () => void;
  onToggleSpan?: () => void;
  onRename: (nextTitle: string) => void;
  onInsertAfter?: () => void;
  onExportBlock?: (format: 'markdown' | 'json') => void;
  onDelete: () => void;
  children: ReactNode;
}

export function BlockShell({
  block,
  icon,
  badge,
  actions,
  compact = false,
  dragHandleProps,
  isDragging = false,
  highlighted = false,
  span = 'full',
  onToggleCollapse,
  onToggleSpan,
  onRename,
  onInsertAfter,
  onExportBlock,
  onDelete,
  children,
}: BlockShellProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(block.title);
  const [exportOpen, setExportOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = setTimeout(() => setConfirmingDelete(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmingDelete]);

  useEffect(() => {
    setDraftTitle(block.title);
  }, [block.title]);

  useEffect(() => {
    if (editingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingTitle]);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== block.title) {
      onRename(trimmed);
    } else {
      setDraftTitle(block.title);
    }
  };

  return (
    <section
      id={`brick-block-${block.id}`}
      data-block-type={block.type}
      className={cn(
        'group/block relative rounded-xl border bg-[var(--solo-surface)] transition-all duration-150',
        isDragging
          ? 'z-30 border-[var(--solo-accent)] opacity-90 shadow-[var(--solo-shadow)]'
          : highlighted
            ? 'border-[var(--solo-accent)] ring-2 ring-[var(--solo-accent-soft)]'
            : 'border-[var(--solo-border)] hover:border-[var(--solo-border-strong)]',
      )}
    >
      <header
        className={cn(
          'flex items-center justify-between gap-2 border-b',
          block.collapsed ? 'border-transparent' : 'border-[var(--solo-border)]',
          compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5',
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            aria-label="拖拽排序"
            title="拖拽调整顺序"
            {...dragHandleProps}
            className={cn(
              'inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-[var(--solo-text-subtle)] transition-colors hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)] active:cursor-grabbing',
              dragHandleProps?.className,
            )}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={block.collapsed ? '展开区块' : '折叠区块'}
            className="inline-flex h-6 w-5 shrink-0 items-center justify-center rounded text-[var(--solo-text-subtle)] transition-colors hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]"
          >
            {block.collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--solo-surface-elevated)] text-[var(--solo-accent)]">
            {icon}
          </span>

          {editingTitle ? (
            <input
              ref={inputRef}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitTitle();
                } else if (e.key === 'Escape') {
                  setDraftTitle(block.title);
                  setEditingTitle(false);
                }
              }}
              className="solo-input h-7 max-w-xs py-0 text-sm font-medium"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              title="点击重命名区块"
              className="truncate rounded px-1 py-0.5 text-left text-sm font-semibold tracking-tight text-[var(--solo-text)] transition-colors hover:bg-[var(--solo-surface-hover)]"
            >
              {block.title}
            </button>
          )}

          {badge ? <div className="ml-1 flex shrink-0 items-center">{badge}</div> : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {actions}

          {!compact && onToggleSpan ? (
            <button
              type="button"
              onClick={onToggleSpan}
              title={span === 'full' ? '切换为半宽并排（50%）' : '切换为通栏（100%）'}
              className="hidden h-7 w-7 items-center justify-center rounded-md text-[var(--solo-text-subtle)] opacity-70 transition-all hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)] group-hover/block:opacity-100 lg:inline-flex"
            >
              {span === 'full' ? (
                <Columns2 className="h-3.5 w-3.5" />
              ) : (
                <RectangleHorizontal className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}

          {onInsertAfter ? (
            <button
              type="button"
              onClick={onInsertAfter}
              title="在此区块下方插入"
              className="hidden h-7 w-7 items-center justify-center rounded-md text-[var(--solo-text-subtle)] opacity-70 transition-all hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)] group-hover/block:opacity-100 sm:inline-flex"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {onExportBlock ? (
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setExportOpen((prev) => !prev)}
                title="导出区块"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--solo-text-subtle)] opacity-70 transition-all hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)] group-hover/block:opacity-100"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              {exportOpen ? (
                <div
                  onMouseLeave={() => setExportOpen(false)}
                  className="absolute right-0 top-8 z-40 w-32 rounded-lg border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] p-1 shadow-[var(--solo-shadow)]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onExportBlock('markdown');
                      setExportOpen(false);
                    }}
                    className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)]"
                  >
                    导出 Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onExportBlock('json');
                      setExportOpen(false);
                    }}
                    className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)]"
                  >
                    导出 JSON
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              if (confirmingDelete) {
                setConfirmingDelete(false);
                onDelete();
              } else {
                setConfirmingDelete(true);
              }
            }}
            onBlur={() => setConfirmingDelete(false)}
            title={confirmingDelete ? '再次点击确认删除' : '删除区块'}
            className={cn(
              'inline-flex h-7 items-center justify-center rounded-md transition-all',
              confirmingDelete
                ? 'bg-[var(--solo-danger-soft)] px-2 text-[11px] font-medium text-[var(--solo-danger)] opacity-100'
                : 'w-7 text-[var(--solo-text-subtle)] opacity-70 hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)] group-hover/block:opacity-100',
            )}
          >
            {confirmingDelete ? '确认?' : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {!block.collapsed ? (
        <div className={cn(compact ? 'p-2.5' : 'p-3 sm:p-4')}>{children}</div>
      ) : null}
    </section>
  );
}
