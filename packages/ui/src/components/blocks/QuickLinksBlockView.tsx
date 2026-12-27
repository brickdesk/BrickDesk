import { useState } from 'react';
import { ExternalLink, Link2, Plus, Trash2 } from 'lucide-react';
import {
  generateId,
  type QuickLinkItem,
  type QuickLinksBlockData,
} from '@brickdesk/core';
import { cn } from '../../utils/cn.js';

export interface QuickLinksBlockViewProps {
  data: QuickLinksBlockData;
  compact?: boolean;
  onChange: (next: QuickLinksBlockData) => void;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function QuickLinksBlockView({
  data,
  compact = false,
  onChange,
}: QuickLinksBlockViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [group, setGroup] = useState('');

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setUrl('');
    setGroup('');
    setFormOpen(true);
  };

  const openEdit = (item: QuickLinkItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setUrl(item.url);
    setGroup(item.group ?? '');
    setFormOpen(true);
  };

  const handleSave = () => {
    const cleanUrl = normalizeUrl(url);
    if (!cleanUrl) return;
    const cleanTitle = title.trim() || getHostname(cleanUrl);
    const cleanGroup = group.trim() || undefined;

    if (editingId) {
      onChange({
        items: data.items.map((item) =>
          item.id === editingId
            ? { ...item, title: cleanTitle, url: cleanUrl, group: cleanGroup }
            : item,
        ),
      });
    } else {
      onChange({
        items: [
          ...data.items,
          { id: generateId(), title: cleanTitle, url: cleanUrl, group: cleanGroup },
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
          已收录 {data.items.length} 个常用入口
        </span>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--solo-accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          添加入口
        </button>
      </div>

      {formOpen ? (
        <div className="space-y-2 rounded-xl border border-[var(--solo-accent)]/50 bg-[var(--solo-bg)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="名称（如 域名控制台）"
              className="solo-input text-xs"
            />
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="网址（如 https://...）"
              className="solo-input text-xs"
            />
            <input
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              placeholder="分组标签（可选，如 运维）"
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
              disabled={!url.trim()}
              onClick={handleSave}
              className="rounded-lg bg-[var(--solo-accent)] px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            >
              {editingId ? '保存' : '添加'}
            </button>
          </div>
        </div>
      ) : null}

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--solo-border)] px-3 py-6 text-center text-xs text-[var(--solo-text-subtle)]">
          收纳域名商、服务器面板、收款后台、统计与代码仓库，一键直达
        </div>
      ) : (
        <div
          className={cn(
            'grid gap-2',
            compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2',
          )}
        >
          {data.items.map((item) => {
            const host = getHostname(item.url);
            const initial = (item.title.trim()[0] || host[0] || 'L').toUpperCase();
            return (
              <div
                key={item.id}
                className="group/link flex items-center justify-between gap-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 py-2 transition-colors hover:border-[var(--solo-accent)]/60"
              >
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-0 flex-1 items-center gap-2.5"
                >
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--solo-accent-soft)] text-xs font-semibold text-[var(--solo-accent)]">
                    {initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-[var(--solo-text)]">
                        {item.title}
                      </span>
                      {item.group ? (
                        <span className="shrink-0 rounded bg-[var(--solo-bg)] px-1 py-0.5 text-[10px] text-[var(--solo-text-subtle)]">
                          {item.group}
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-[10.5px] text-[var(--solo-text-subtle)]">
                      {host}
                    </div>
                  </div>
                  <ExternalLink className="h-3 w-3 shrink-0 text-[var(--solo-text-subtle)] opacity-0 transition-opacity group-hover/link:opacity-100" />
                </a>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    title="编辑"
                    className="rounded p-1 text-[var(--solo-text-subtle)] opacity-60 hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)] hover:opacity-100"
                  >
                    <Link2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    title="移除"
                    className="rounded p-1 text-[var(--solo-text-subtle)] opacity-60 hover:bg-[var(--solo-danger-soft)] hover:text-[var(--solo-danger)] hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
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
