import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  FileJson,
  Plus,
  RectangleHorizontal,
  Trash2,
} from 'lucide-react';
import {
  BLOCK_META_MAP,
  MAX_FOCUS_TASKS,
  formatCurrency,
  summarizeAssetRenewals,
  summarizeProjectPipeline,
  type BlockDataMap,
  type BlockType,
  type CurrencyCode,
  type MonthlyMetricsSummary,
  type BrickBlock,
} from '@brickdesk/core';
import { BlockShell } from './BlockShell.js';
import { ContextMenu, type ContextMenuItem } from './ContextMenu.js';
import { SlashCommandMenu, renderBlockIcon } from './SlashCommandMenu.js';
import { FocusBlockView } from './blocks/FocusBlockView.js';
import { ProjectPipelineBlockView } from './blocks/ProjectPipelineBlockView.js';
import { AssetRenewalBlockView } from './blocks/AssetRenewalBlockView.js';
import { MetricsBriefBlockView } from './blocks/MetricsBriefBlockView.js';
import { ClipNoteBlockView } from './blocks/ClipNoteBlockView.js';
import { DailyReviewBlockView } from './blocks/DailyReviewBlockView.js';
import { QuickLinksBlockView } from './blocks/QuickLinksBlockView.js';
import { CountdownBlockView } from './blocks/CountdownBlockView.js';
import { cn } from '../utils/cn.js';

export interface BlockEngineProps {
  blocks: BrickBlock[];
  pageDate: string;
  compact?: boolean;
  highlightedBlockId?: string | null;
  exchangeRates?: Record<CurrencyCode, number>;
  monthlySummary?: MonthlyMetricsSummary;
  onUpdateBlockData: <T extends BlockType>(
    blockId: string,
    nextData: BlockDataMap[T],
  ) => void | Promise<void>;
  onUpdateBlockMeta: (
    blockId: string,
    patch: Partial<Pick<BrickBlock, 'title' | 'collapsed' | 'span'>>,
  ) => void | Promise<void>;
  onReorderBlocks: (orderedBlockIds: string[]) => void | Promise<void>;
  onInsertBlock: (
    type: BlockType,
    afterBlockId?: string,
  ) => void | Promise<void>;
  onDeleteBlock: (blockId: string) => void | Promise<void>;
  onExportBlock?: (
    block: BrickBlock,
    format: 'markdown' | 'json',
  ) => void | Promise<void>;
  onTriggerWebhook?: (
    blockId: string,
    endpointUrl: string,
  ) => void | Promise<void>;
  className?: string;
}

function getBlockHeaderBadge(
  block: BrickBlock,
  pageDate: string,
  exchangeRates?: Record<CurrencyCode, number>,
): ReactNode {
  switch (block.type) {
    case 'focus-block': {
      const count = block.data.tasks.length;
      return (
        <span className="rounded-md bg-[var(--solo-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--solo-text-muted)]">
          {count}/{MAX_FOCUS_TASKS}
        </span>
      );
    }
    case 'project-pipeline-block': {
      const summary = summarizeProjectPipeline(block.data.items, {
        baseCurrency: block.data.defaultCurrency,
        exchangeRates,
      });
      if (summary.totalPendingBalance <= 0) return null;
      return (
        <span className="rounded-md bg-[var(--solo-warning-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--solo-warning)]">
          尾款 {formatCurrency(summary.totalPendingBalance, summary.baseCurrency)}
        </span>
      );
    }
    case 'asset-renewal-block': {
      const summary = summarizeAssetRenewals(block.data.items, {
        referenceDate: pageDate,
        warningThresholdDays: block.data.warningThresholdDays,
        criticalThresholdDays: block.data.criticalThresholdDays,
        exchangeRates,
      });
      const urgent = summary.expiredCount + summary.criticalCount;
      if (urgent > 0) {
        return (
          <span className="rounded-md bg-[var(--solo-danger-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--solo-danger)]">
            急需续费 {urgent}
          </span>
        );
      }
      if (summary.warningCount > 0) {
        return (
          <span className="rounded-md bg-[var(--solo-warning-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--solo-warning)]">
            即将到期 {summary.warningCount}
          </span>
        );
      }
      return null;
    }
    case 'daily-review-block': {
      const checked = block.data.habits.filter((h) => h.checked).length;
      return (
        <span className="rounded-md bg-[var(--solo-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--solo-text-muted)]">
          {checked}/{block.data.habits.length}
        </span>
      );
    }
    case 'quick-links-block':
      return (
        <span className="rounded-md bg-[var(--solo-bg)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-muted)]">
          {block.data.items.length}
        </span>
      );
    case 'countdown-block':
      return (
        <span className="rounded-md bg-[var(--solo-bg)] px-1.5 py-0.5 text-[10px] text-[var(--solo-text-muted)]">
          {block.data.items.length}
        </span>
      );
    default:
      return null;
  }
}

function getDefaultBlockSpan(type: BlockType): 'full' | 'half' {
  if (
    type === 'focus-block' ||
    type === 'project-pipeline-block' ||
    type === 'asset-renewal-block'
  ) {
    return 'full';
  }
  return 'half';
}

interface SortableBlockItemProps {
  block: BrickBlock;
  pageDate: string;
  compact: boolean;
  highlighted: boolean;
  resolvedSpan: 'full' | 'half';
  exchangeRates?: Record<CurrencyCode, number>;
  monthlySummary?: MonthlyMetricsSummary;
  onUpdateBlockData: BlockEngineProps['onUpdateBlockData'];
  onUpdateBlockMeta: BlockEngineProps['onUpdateBlockMeta'];
  onOpenSlashAfter: (blockId: string) => void;
  onBlockContextMenu: (e: React.MouseEvent, block: BrickBlock) => void;
  onDeleteBlock: BlockEngineProps['onDeleteBlock'];
  onExportBlock?: BlockEngineProps['onExportBlock'];
  onTriggerWebhook?: BlockEngineProps['onTriggerWebhook'];
}

function SortableBlockItem({
  block,
  pageDate,
  compact,
  highlighted,
  resolvedSpan,
  exchangeRates,
  monthlySummary,
  onUpdateBlockData,
  onUpdateBlockMeta,
  onOpenSlashAfter,
  onBlockContextMenu,
  onDeleteBlock,
  onExportBlock,
  onTriggerWebhook,
}: SortableBlockItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: block.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const meta = BLOCK_META_MAP[block.type];

  const renderContent = () => {
    switch (block.type) {
      case 'focus-block':
        return (
          <FocusBlockView
            data={block.data}
            compact={compact}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'project-pipeline-block':
        return (
          <ProjectPipelineBlockView
            data={block.data}
            compact={compact}
            exchangeRates={exchangeRates}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'asset-renewal-block':
        return (
          <AssetRenewalBlockView
            data={block.data}
            compact={compact}
            exchangeRates={exchangeRates}
            referenceDate={pageDate}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'metrics-brief-block':
        return (
          <MetricsBriefBlockView
            data={block.data}
            compact={compact}
            exchangeRates={exchangeRates}
            monthlySummary={monthlySummary}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
            onTriggerWebhook={
              onTriggerWebhook
                ? (url) => onTriggerWebhook(block.id, url)
                : undefined
            }
          />
        );
      case 'clip-note-block':
        return (
          <ClipNoteBlockView
            data={block.data}
            compact={compact}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'daily-review-block':
        return (
          <DailyReviewBlockView
            data={block.data}
            compact={compact}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'quick-links-block':
        return (
          <QuickLinksBlockView
            data={block.data}
            compact={compact}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
      case 'countdown-block':
        return (
          <CountdownBlockView
            data={block.data}
            referenceDate={pageDate}
            onChange={(next) => void onUpdateBlockData(block.id, next)}
          />
        );
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onContextMenu={(e) => onBlockContextMenu(e, block)}
      className={cn(
        !compact && resolvedSpan === 'full' && 'lg:col-span-2',
        'min-w-0',
      )}
    >
      <BlockShell
        block={block}
        icon={renderBlockIcon(meta.icon, 'h-3.5 w-3.5')}
        badge={getBlockHeaderBadge(block, pageDate, exchangeRates)}
        compact={compact}
        span={resolvedSpan}
        isDragging={isDragging}
        highlighted={highlighted}
        dragHandleProps={{ ...attributes, ...listeners }}
        onToggleCollapse={() =>
          void onUpdateBlockMeta(block.id, { collapsed: !block.collapsed })
        }
        onToggleSpan={
          compact
            ? undefined
            : () =>
                void onUpdateBlockMeta(block.id, {
                  span: resolvedSpan === 'full' ? 'half' : 'full',
                })
        }
        onRename={(title) => void onUpdateBlockMeta(block.id, { title })}
        onInsertAfter={() => onOpenSlashAfter(block.id)}
        onExportBlock={
          onExportBlock
            ? (format) => void onExportBlock(block, format)
            : undefined
        }
        onDelete={() => void onDeleteBlock(block.id)}
      >
        {renderContent()}
      </BlockShell>
    </div>
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function BlockEngine({
  blocks,
  pageDate,
  compact = false,
  highlightedBlockId = null,
  exchangeRates,
  monthlySummary,
  onUpdateBlockData,
  onUpdateBlockMeta,
  onReorderBlocks,
  onInsertBlock,
  onDeleteBlock,
  onExportBlock,
  onTriggerWebhook,
  className,
}: BlockEngineProps) {
  const [slashOpen, setSlashOpen] = useState(false);
  const [insertAfterId, setInsertAfterId] = useState<string | undefined>(
    undefined,
  );
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    block: BrickBlock | null;
  }>({ open: false, x: 0, y: 0, block: null });

  const handleBlockContextMenu = useCallback(
    (e: React.MouseEvent, block: BrickBlock) => {
      if (isEditableElement(e.target)) return;
      const sel = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
      if (sel && sel.trim().length > 0) return;
      e.preventDefault();
      e.stopPropagation();
      setCtxMenu({ open: true, x: e.clientX, y: e.clientY, block });
    },
    [],
  );

  const blockMenuItems: ContextMenuItem[] = ctxMenu.block
    ? (() => {
        const b = ctxMenu.block;
        const resolvedSpan = b.span ?? getDefaultBlockSpan(b.type);
        const list: ContextMenuItem[] = [
          {
            id: 'toggle-collapse',
            label: b.collapsed ? '展开区块' : '折叠区块',
            icon: b.collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            ),
            onSelect: () =>
              void onUpdateBlockMeta(b.id, { collapsed: !b.collapsed }),
          },
          ...(compact
            ? []
            : [
                {
                  id: 'toggle-span',
                  label:
                    resolvedSpan === 'full'
                      ? '切换为半宽并排（50%）'
                      : '切换为通栏（100%）',
                  icon:
                    resolvedSpan === 'full' ? (
                      <Columns2 className="h-3.5 w-3.5" />
                    ) : (
                      <RectangleHorizontal className="h-3.5 w-3.5" />
                    ),
                  onSelect: () =>
                    void onUpdateBlockMeta(b.id, {
                      span: resolvedSpan === 'full' ? 'half' : 'full',
                    }),
                },
              ]),
          {
            id: 'insert-after',
            label: '在下方插入区块',
            icon: <Plus className="h-3.5 w-3.5" />,
            shortcut: '/',
            onSelect: () => handleOpenSlashAfter(b.id),
          },
        ];
        if (onExportBlock) {
          list.push(
            { type: 'separator', id: 'sep-export' },
            {
              id: 'export-md',
              label: '导出 Markdown',
              icon: <Download className="h-3.5 w-3.5" />,
              onSelect: () => void onExportBlock(b, 'markdown'),
            },
            {
              id: 'export-json',
              label: '导出 JSON',
              icon: <FileJson className="h-3.5 w-3.5" />,
              onSelect: () => void onExportBlock(b, 'json'),
            },
          );
        }
        list.push(
          { type: 'separator', id: 'sep-del' },
          {
            id: 'delete-block',
            label: '删除此区块',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () => void onDeleteBlock(b.id),
          },
        );
        return list;
      })()
    : [];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // 在空白处按 `/` 全局呼出斜杠命令面板
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setInsertAfterId(undefined);
        setSlashOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) {
        return;
      }
      const oldIndex = blocks.findIndex((b) => b.id === active.id);
      const newIndex = blocks.findIndex((b) => b.id === over.id);
      if (oldIndex < 0 || newIndex < 0) {
        return;
      }
      const reordered = arrayMove(blocks, oldIndex, newIndex);
      void onReorderBlocks(reordered.map((b) => b.id));
    },
    [blocks, onReorderBlocks],
  );

  const handleOpenSlashAfter = useCallback((blockId: string) => {
    setInsertAfterId(blockId);
    setSlashOpen(true);
  }, []);

  return (
    <div className={cn('space-y-3', className)}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={blocks.map((b) => b.id)}
          strategy={verticalListSortingStrategy}
        >
          <div
            className={cn(
              compact
                ? 'space-y-2.5'
                : 'grid grid-cols-1 grid-flow-dense items-start gap-3.5 lg:grid-cols-2',
            )}
          >
            {blocks.map((block) => (
              <SortableBlockItem
                key={block.id}
                block={block}
                pageDate={pageDate}
                compact={compact}
                highlighted={highlightedBlockId === block.id}
                resolvedSpan={block.span ?? getDefaultBlockSpan(block.type)}
                exchangeRates={exchangeRates}
                monthlySummary={monthlySummary}
                onUpdateBlockData={onUpdateBlockData}
                onUpdateBlockMeta={onUpdateBlockMeta}
                onOpenSlashAfter={handleOpenSlashAfter}
                onBlockContextMenu={handleBlockContextMenu}
                onDeleteBlock={onDeleteBlock}
                onExportBlock={onExportBlock}
                onTriggerWebhook={onTriggerWebhook}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {/* 底部快速插入触发条 */}
      <button
        type="button"
        onClick={() => {
          setInsertAfterId(undefined);
          setSlashOpen(true);
        }}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--solo-border-strong)] bg-transparent px-4 py-3 text-xs text-[var(--solo-text-subtle)] transition-colors hover:border-[var(--solo-accent)] hover:bg-[var(--solo-accent-soft)] hover:text-[var(--solo-text)]"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>按</span>
        <kbd className="solo-kbd">/</kbd>
        <span>或点击插入预制业务区块</span>
      </button>

      <SlashCommandMenu
        open={slashOpen}
        onClose={() => setSlashOpen(false)}
        onSelect={(type) => void onInsertBlock(type, insertAfterId)}
      />

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={blockMenuItems}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
