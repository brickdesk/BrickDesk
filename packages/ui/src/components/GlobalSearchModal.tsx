import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, CornerDownLeft, Plus, Search } from 'lucide-react';
import {
  BLOCK_META_LIST,
  BLOCK_META_MAP,
  formatCurrency,
  type BlockType,
  type DailyPage,
  type BrickBlock,
} from '@brickdesk/core';
import { cn } from '../utils/cn.js';
import { renderBlockIcon } from './SlashCommandMenu.js';

interface SearchResultItem {
  id: string;
  kind: 'page' | 'block' | 'action';
  title: string;
  subtitle: string;
  badge: string;
  icon: string;
  pageDate?: string;
  blockId?: string;
  blockType?: BlockType;
}

export interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  pages: DailyPage[];
  blocks: BrickBlock[];
  onNavigate: (pageDate: string, blockId?: string) => void;
  onInsertBlock?: (type: BlockType) => void;
}

function extractBlockSearchText(block: BrickBlock): {
  snippet: string;
  searchable: string;
} {
  switch (block.type) {
    case 'focus-block': {
      const titles = block.data.tasks.map((t) => t.title);
      return {
        snippet: titles[0] ?? `${block.data.tasks.length} 个聚焦任务`,
        searchable: titles.join(' '),
      };
    }
    case 'project-pipeline-block': {
      const parts = block.data.items.map(
        (i) => `${i.projectName} ${i.clientName} ${i.notes ?? ''}`,
      );
      const first = block.data.items[0];
      return {
        snippet: first
          ? `${first.projectName} · ${first.clientName}（共 ${block.data.items.length} 项）`
          : '暂无项目',
        searchable: parts.join(' '),
      };
    }
    case 'asset-renewal-block': {
      const parts = block.data.items.map(
        (i) => `${i.name} ${i.provider ?? ''} ${i.notes ?? ''}`,
      );
      const first = block.data.items[0];
      return {
        snippet: first
          ? `${first.name} 到期 ${first.expiryDate}（共 ${block.data.items.length} 项）`
          : '暂无资产',
        searchable: parts.join(' '),
      };
    }
    case 'metrics-brief-block': {
      const parts = block.data.transactions.map(
        (tx) => `${tx.label} ${formatCurrency(tx.amount, tx.currency)} ${tx.note ?? ''}`,
      );
      return {
        snippet: `UV ${block.data.traffic.uv} / PV ${block.data.traffic.pv} · ${block.data.transactions.length} 笔流水`,
        searchable: parts.join(' '),
      };
    }
    case 'clip-note-block': {
      const linkTitle = block.data.linkPreview?.title ?? '';
      const linkUrl = block.data.linkPreview?.url ?? '';
      const tags = block.data.tags.join(' ');
      const preview =
        linkTitle ||
        block.data.markdown.replace(/\s+/g, ' ').trim().slice(0, 60) ||
        '空笔记';
      return {
        snippet: preview,
        searchable: `${linkTitle} ${linkUrl} ${block.data.markdown} ${tags}`,
      };
    }
    case 'daily-review-block': {
      const habits = block.data.habits.map((h) => h.label).join(' ');
      return {
        snippet: block.data.summary.trim() || `${block.data.habits.length} 项打卡`,
        searchable: `${habits} ${block.data.summary}`,
      };
    }
    case 'quick-links-block': {
      const parts = block.data.items.map(
        (i) => `${i.title} ${i.url} ${i.group ?? ''}`,
      );
      const first = block.data.items[0];
      return {
        snippet: first
          ? `${first.title}（共 ${block.data.items.length} 个入口）`
          : '暂无常用入口',
        searchable: parts.join(' '),
      };
    }
    case 'countdown-block': {
      const parts = block.data.items.map(
        (i) => `${i.title} ${i.targetDate} ${i.tag ?? ''}`,
      );
      const first = block.data.items[0];
      return {
        snippet: first
          ? `${first.title} · ${first.targetDate}（共 ${block.data.items.length} 项）`
          : '暂无倒计时',
        searchable: parts.join(' '),
      };
    }
  }
}

export function GlobalSearchModal({
  open,
  onClose,
  pages,
  blocks,
  onNavigate,
  onInsertBlock,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const items: SearchResultItem[] = [];

    // 区块内容命中
    for (const block of blocks) {
      if (block.deletedAt) continue;
      const meta = BLOCK_META_MAP[block.type];
      const { snippet, searchable } = extractBlockSearchText(block);
      const haystack = `${block.title} ${block.pageDate} ${meta.name} ${meta.pinyin} ${searchable}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        items.push({
          id: `block-${block.id}`,
          kind: 'block',
          title: block.title,
          subtitle: snippet,
          badge: block.pageDate,
          icon: meta.icon,
          pageDate: block.pageDate,
          blockId: block.id,
        });
      }
      if (items.length >= 24 && !q) break;
    }

    // 日期页面命中
    for (const page of pages) {
      const haystack = `${page.date} ${page.title}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        items.push({
          id: `page-${page.date}`,
          kind: 'page',
          title: page.title,
          subtitle: `${page.blockIds.length} 个区块`,
          badge: '日期页面',
          icon: 'Calendar',
          pageDate: page.date,
        });
      }
      if (items.length >= 40) break;
    }

    // 快捷插入动作
    if (onInsertBlock) {
      for (const meta of BLOCK_META_LIST) {
        const haystack = `${meta.name} ${meta.englishName} ${meta.pinyin} 插入 新建 ${meta.keywords.join(' ')}`.toLowerCase();
        if (!q || haystack.includes(q)) {
          items.push({
            id: `action-${meta.type}`,
            kind: 'action',
            title: `插入「${meta.name}」区块`,
            subtitle: meta.description,
            badge: '快捷操作',
            icon: meta.icon,
            blockType: meta.type,
          });
        }
      }
    }

    return items.slice(0, 40);
  }, [blocks, onInsertBlock, pages, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const executeItem = useCallback(
    (item: SearchResultItem) => {
      if (item.kind === 'action' && item.blockType && onInsertBlock) {
        onInsertBlock(item.blockType);
        onClose();
        return;
      }
      if (item.pageDate) {
        onNavigate(item.pageDate, item.blockId);
        onClose();
      }
    },
    [onClose, onInsertBlock, onNavigate],
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev + 1) % results.length : 0,
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0,
        );
      } else if (event.key === 'Enter') {
        const picked = results[activeIndex];
        if (picked) {
          event.preventDefault();
          executeItem(picked);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeIndex, executeItem, onClose, open, results]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)] shadow-[var(--solo-shadow)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--solo-border)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--solo-text-subtle)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索任务、客户、尾款、域名、账目、笔记或插入区块..."
            className="w-full bg-transparent text-sm text-[var(--solo-text)] placeholder:text-[var(--solo-text-subtle)] focus:outline-none"
          />
          <kbd className="solo-kbd shrink-0">ESC</kbd>
        </div>

        <div className="solo-scroll max-h-96 overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--solo-text-subtle)]">
              没有找到与 “{query}” 匹配的内容
            </div>
          ) : (
            results.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                    active
                      ? 'bg-[var(--solo-accent-soft)]'
                      : 'hover:bg-[var(--solo-surface-hover)]',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                      active
                        ? 'border-[var(--solo-accent)] bg-[var(--solo-surface)] text-[var(--solo-accent)]'
                        : 'border-[var(--solo-border)] bg-[var(--solo-surface)] text-[var(--solo-text-muted)]',
                    )}
                  >
                    {item.kind === 'page' ? (
                      <Calendar className="h-4 w-4" />
                    ) : item.kind === 'action' ? (
                      <Plus className="h-4 w-4" />
                    ) : (
                      renderBlockIcon(item.icon, 'h-4 w-4')
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-[var(--solo-text)]">
                        {item.title}
                      </span>
                      <span className="shrink-0 rounded bg-[var(--solo-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--solo-text-subtle)]">
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--solo-text-subtle)]">
                      {item.subtitle}
                    </p>
                  </div>

                  {active ? (
                    <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[var(--solo-accent)]" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--solo-border)] px-4 py-2 text-[11px] text-[var(--solo-text-subtle)]">
          <span>↑↓ 切换 · Enter 跳转</span>
          <span>共 {results.length} 条结果</span>
        </div>
      </div>
    </div>
  );
}
