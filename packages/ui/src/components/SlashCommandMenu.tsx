import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Hourglass,
  Kanban,
  Link2,
  Search,
  ShieldAlert,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  BLOCK_META_LIST,
  type BlockMeta,
  type BlockType,
} from '@brickdesk/core';
import { cn } from '../utils/cn.js';

export function renderBlockIcon(iconName: string, className = 'h-4 w-4') {
  switch (iconName) {
    case 'Target':
      return <Target className={className} />;
    case 'Kanban':
      return <Kanban className={className} />;
    case 'ShieldAlert':
      return <ShieldAlert className={className} />;
    case 'TrendingUp':
      return <TrendingUp className={className} />;
    case 'BookmarkPlus':
      return <BookmarkPlus className={className} />;
    case 'CheckCircle2':
      return <CheckCircle2 className={className} />;
    case 'Link2':
      return <Link2 className={className} />;
    case 'Hourglass':
      return <Hourglass className={className} />;
    default:
      return <BookmarkPlus className={className} />;
  }
}

export interface SlashCommandAnchor {
  top: number;
  left: number;
}

export interface SlashCommandMenuProps {
  open: boolean;
  onClose: () => void;
  onSelect: (type: BlockType) => void;
  anchorRect?: SlashCommandAnchor | null;
  initialQuery?: string;
}

function matchesMeta(meta: BlockMeta, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }
  return (
    meta.name.toLowerCase().includes(query) ||
    meta.englishName.toLowerCase().includes(query) ||
    meta.pinyin.toLowerCase().includes(query) ||
    meta.description.toLowerCase().includes(query) ||
    meta.keywords.some((kw) => kw.toLowerCase().includes(query))
  );
}

export function SlashCommandMenu({
  open,
  onClose,
  onSelect,
  anchorRect,
  initialQuery = '',
}: SlashCommandMenuProps) {
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(
    () => BLOCK_META_LIST.filter((meta) => matchesMeta(meta, query)),
    [query],
  );

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, initialQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev + 1) % filtered.length : 0,
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (event.key === 'Enter') {
        const picked = filtered[activeIndex];
        if (picked) {
          event.preventDefault();
          onSelect(picked.type);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, filtered, onClose, onSelect, open]);

  if (!open) {
    return null;
  }

  const panelStyle = anchorRect
    ? {
        position: 'fixed' as const,
        top: Math.min(anchorRect.top + 8, Math.max(24, window.innerHeight - 390)),
        left: Math.min(anchorRect.left, Math.max(16, window.innerWidth - 360)),
      }
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-20 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        style={panelStyle}
        className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] shadow-[var(--solo-shadow)]"
      >
        <div className="flex items-center gap-2 border-b border-[var(--solo-border)] px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--solo-text-subtle)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入中文名、英文或拼音首字母（如 jrjj / zcxf）..."
            className="w-full bg-transparent text-sm text-[var(--solo-text)] placeholder:text-[var(--solo-text-subtle)] focus:outline-none"
          />
          <kbd className="solo-kbd shrink-0">ESC</kbd>
        </div>

        <div className="solo-scroll max-h-80 overflow-y-auto p-1.5">
          <div className="px-2 py-1 text-[11px] font-medium text-[var(--solo-text-subtle)]">
            插入预制业务区块
          </div>
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--solo-text-subtle)]">
              未匹配到对应区块，试试输入“聚焦”“尾款”或“zcxf”
            </div>
          ) : (
            filtered.map((meta, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={meta.type}
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    onSelect(meta.type);
                    onClose();
                  }}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                    isActive
                      ? 'bg-[var(--solo-accent-soft)] text-[var(--solo-text)]'
                      : 'text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)]',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                      isActive
                        ? 'border-[var(--solo-accent)] bg-[var(--solo-surface)] text-[var(--solo-accent)]'
                        : 'border-[var(--solo-border)] bg-[var(--solo-surface)] text-[var(--solo-text-muted)]',
                    )}
                  >
                    {renderBlockIcon(meta.icon, 'h-4 w-4')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-[var(--solo-text)]">
                        {meta.name}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <kbd className="solo-kbd uppercase">{meta.pinyin}</kbd>
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs text-[var(--solo-text-subtle)]">
                      {meta.description}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--solo-border)] px-3 py-2 text-[11px] text-[var(--solo-text-subtle)]">
          <span>↑↓ 选择 · Enter 插入</span>
          <span>支持拼音首字母秒搜</span>
        </div>
      </div>
    </div>
  );
}
