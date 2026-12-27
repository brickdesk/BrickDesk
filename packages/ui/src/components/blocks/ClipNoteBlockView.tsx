import { useMemo, useState, type ReactNode } from 'react';
import {
  Check,
  Columns2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Link2,
  Plus,
  X,
} from 'lucide-react';
import type { ClipNoteBlockData } from '@brickdesk/core';
import { cn } from '../../utils/cn.js';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  type MarkdownNode,
} from '../../utils/markdown.js';

export interface ClipNoteBlockViewProps {
  data: ClipNoteBlockData;
  compact?: boolean;
  onChange: (next: ClipNoteBlockData) => void;
}

function CodeBlockRenderer({
  language,
  content,
}: {
  language: string;
  content: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-[var(--solo-border-strong)] bg-[#0d1016]">
      <div className="flex items-center justify-between border-b border-[var(--solo-border)] px-3 py-1 text-[10px] text-neutral-400">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-neutral-300 transition-colors hover:bg-white/10"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              已复制
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              复制
            </>
          )}
        </button>
      </div>
      <pre className="solo-scroll overflow-x-auto p-3 font-mono text-xs leading-relaxed text-neutral-100">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string): ReactNode[] {
  const tokens = parseInlineTokens(text);
  return tokens.map((token, idx) => {
    switch (token.type) {
      case 'code':
        return (
          <code
            key={idx}
            className="rounded bg-[var(--solo-surface-hover)] px-1 py-0.5 font-mono text-[12px] text-[var(--solo-accent)]"
          >
            {token.value}
          </code>
        );
      case 'bold':
        return (
          <strong key={idx} className="font-semibold text-[var(--solo-text)]">
            {token.value}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {token.value}
          </em>
        );
      case 'strike':
        return (
          <del key={idx} className="text-[var(--solo-text-subtle)] line-through">
            {token.value}
          </del>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={token.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--solo-accent)] underline underline-offset-2 hover:opacity-80"
          >
            {token.label}
          </a>
        );
      case 'text':
        return <span key={idx}>{token.value}</span>;
    }
  });
}

function renderMarkdownNode(node: MarkdownNode, idx: number): ReactNode {
  switch (node.type) {
    case 'heading': {
      if (node.level === 1) {
        return (
          <h1 key={idx} className="mt-2 mb-1 text-base font-bold text-[var(--solo-text)]">
            {renderInline(node.text)}
          </h1>
        );
      }
      if (node.level === 2) {
        return (
          <h2 key={idx} className="mt-2 mb-1 text-sm font-semibold text-[var(--solo-text)]">
            {renderInline(node.text)}
          </h2>
        );
      }
      return (
        <h3 key={idx} className="mt-1.5 mb-0.5 text-xs font-semibold text-[var(--solo-text)]">
          {renderInline(node.text)}
        </h3>
      );
    }
    case 'code':
      return (
        <CodeBlockRenderer
          key={idx}
          language={node.language}
          content={node.content}
        />
      );
    case 'blockquote':
      return (
        <blockquote
          key={idx}
          className="my-1.5 border-l-2 border-[var(--solo-accent)] pl-3 text-xs text-[var(--solo-text-muted)]"
        >
          {node.lines.map((line, i) => (
            <p key={i}>{renderInline(line)}</p>
          ))}
        </blockquote>
      );
    case 'list': {
      const ListTag = node.ordered ? 'ol' : 'ul';
      return (
        <ListTag
          key={idx}
          className={cn(
            'my-1.5 space-y-1 pl-5 text-xs text-[var(--solo-text)]',
            node.ordered ? 'list-decimal' : 'list-disc',
          )}
        >
          {node.items.map((item, i) => (
            <li key={i} className={item.checked !== undefined ? 'list-none -ml-5' : undefined}>
              {item.checked !== undefined ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      'inline-flex h-3.5 w-3.5 items-center justify-center rounded border',
                      item.checked
                        ? 'border-[var(--solo-success)] bg-[var(--solo-success)] text-white'
                        : 'border-[var(--solo-border-strong)]',
                    )}
                  >
                    {item.checked ? <Check className="h-2.5 w-2.5" /> : null}
                  </span>
                  <span className={item.checked ? 'line-through text-[var(--solo-text-subtle)]' : ''}>
                    {renderInline(item.text)}
                  </span>
                </span>
              ) : (
                renderInline(item.text)
              )}
            </li>
          ))}
        </ListTag>
      );
    }
    case 'hr':
      return <hr key={idx} className="my-2 border-[var(--solo-border)]" />;
    case 'paragraph':
      return (
        <p key={idx} className="my-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--solo-text)]">
          {renderInline(node.text)}
        </p>
      );
  }
}

export function ClipNoteBlockView({
  data,
  compact = false,
  onChange,
}: ClipNoteBlockViewProps) {
  const [viewMode, setViewMode] = useState<'edit' | 'preview' | 'split'>(
    data.markdown.trim() ? (compact ? 'preview' : 'split') : 'edit',
  );
  const [tagDraft, setTagDraft] = useState('');
  const [linkFormOpen, setLinkFormOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState(data.linkPreview?.url ?? '');
  const [linkTitle, setLinkTitle] = useState(data.linkPreview?.title ?? '');
  const [linkExcerpt, setLinkExcerpt] = useState(data.linkPreview?.excerpt ?? '');

  const ast = useMemo(
    () => parseMarkdownBlocks(data.markdown),
    [data.markdown],
  );

  const handleAddTag = () => {
    const clean = tagDraft.trim().replace(/^#/, '');
    if (!clean || data.tags.includes(clean)) {
      setTagDraft('');
      return;
    }
    onChange({ ...data, tags: [...data.tags, clean] });
    setTagDraft('');
  };

  const handleSaveLink = () => {
    const url = linkUrl.trim();
    if (!/^https?:\/\//i.test(url)) return;
    let siteName = '';
    try {
      siteName = new URL(url).hostname;
    } catch {
      siteName = '';
    }
    onChange({
      ...data,
      linkPreview: {
        url,
        title: linkTitle.trim() || url,
        siteName,
        excerpt: linkExcerpt.trim() || undefined,
        clippedAt: new Date().toISOString(),
      },
    });
    setLinkFormOpen(false);
  };

  return (
    <div className="space-y-3">
      {/* 外链剪藏卡片 */}
      {data.linkPreview ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-[10px] text-[var(--solo-text-subtle)]">
              <span className="truncate font-mono">
                {data.linkPreview.siteName || data.linkPreview.url}
              </span>
              {data.source === 'extension' ? (
                <span className="rounded bg-[var(--solo-accent-soft)] px-1.5 py-0.5 text-[var(--solo-accent)]">
                  插件剪藏
                </span>
              ) : null}
            </div>
            <a
              href={data.linkPreview.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--solo-text)] hover:text-[var(--solo-accent)]"
            >
              <span className="truncate">{data.linkPreview.title}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            {data.linkPreview.excerpt ? (
              <p className="line-clamp-2 text-[11px] text-[var(--solo-text-muted)]">
                {data.linkPreview.excerpt}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onChange({ ...data, linkPreview: undefined })}
            title="移除外链卡片"
            className="rounded p-1 text-[var(--solo-text-subtle)] hover:text-[var(--solo-danger)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* 工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('edit')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]',
              viewMode === 'edit'
                ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                : 'text-[var(--solo-text-subtle)]',
            )}
          >
            <Edit3 className="h-3 w-3" />
            编辑
          </button>
          {!compact ? (
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]',
                viewMode === 'split'
                  ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                  : 'text-[var(--solo-text-subtle)]',
              )}
            >
              <Columns2 className="h-3 w-3" />
              分栏
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]',
              viewMode === 'preview'
                ? 'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]'
                : 'text-[var(--solo-text-subtle)]',
            )}
          >
            <Eye className="h-3 w-3" />
            预览
          </button>
        </div>

        <button
          type="button"
          onClick={() => setLinkFormOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--solo-border)] px-2 py-1 text-[11px] text-[var(--solo-text-muted)] hover:border-[var(--solo-border-strong)] hover:text-[var(--solo-text)]"
        >
          <Link2 className="h-3 w-3" />
          {data.linkPreview ? '更新外链' : '添加外链'}
        </button>
      </div>

      {linkFormOpen ? (
        <div className="space-y-2 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="solo-input font-mono text-xs"
            />
            <input
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder="卡片标题"
              className="solo-input text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              value={linkExcerpt}
              onChange={(e) => setLinkExcerpt(e.target.value)}
              placeholder="摘录或备注（可选）"
              className="solo-input flex-1 text-xs"
            />
            <button
              type="button"
              onClick={handleSaveLink}
              className="shrink-0 rounded-lg bg-[var(--solo-accent)] px-3 py-1.5 text-xs font-medium text-white"
            >
              保存
            </button>
          </div>
        </div>
      ) : null}

      {/* Markdown 编辑 / 实时渲染区域 */}
      <div
        className={cn(
          'grid gap-3',
          viewMode === 'split' && !compact ? 'md:grid-cols-2' : 'grid-cols-1',
        )}
      >
        {viewMode === 'edit' || (viewMode === 'split' && !compact) ? (
          <textarea
            rows={compact ? 5 : 7}
            value={data.markdown}
            onChange={(e) => onChange({ ...data, markdown: e.target.value })}
            placeholder={'支持 Markdown 实时渲染：\n# 标题  **加粗**  `行内代码`\n- [x] 任务列表\n```ts\nconsole.log("BrickDesk")\n```'}
            className="solo-input solo-scroll resize-y font-mono text-xs leading-relaxed"
          />
        ) : null}

        {viewMode === 'preview' || (viewMode === 'split' && !compact) ? (
          <div className="solo-scroll min-h-[120px] max-h-96 overflow-y-auto rounded-lg border border-[var(--solo-border)] bg-[var(--solo-bg)] p-3">
            {ast.length === 0 ? (
              <p className="text-xs text-[var(--solo-text-subtle)]">
                暂无 Markdown 内容，切换到“编辑”开始记录灵感或代码片段
              </p>
            ) : (
              ast.map((node, idx) => renderMarkdownNode(node, idx))
            )}
          </div>
        ) : null}
      </div>

      {/* 标签栏 */}
      <div className="flex flex-wrap items-center gap-1.5">
        {data.tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--solo-text-muted)]"
          >
            #{tag}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...data,
                  tags: data.tags.filter((t) => t !== tag),
                })
              }
              className="text-[var(--solo-text-subtle)] hover:text-[var(--solo-danger)]"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}
        <div className="inline-flex items-center gap-1">
          <input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagDraft.trim()) {
                handleAddTag();
              }
            }}
            placeholder="加标签"
            className="h-6 w-20 rounded-md border border-dashed border-[var(--solo-border-strong)] bg-transparent px-2 text-[11px] text-[var(--solo-text)] placeholder:text-[var(--solo-text-subtle)] focus:border-[var(--solo-accent)] focus:outline-none"
          />
          {tagDraft.trim() ? (
            <button
              type="button"
              onClick={handleAddTag}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--solo-accent-soft)] text-[var(--solo-accent)]"
            >
              <Plus className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
