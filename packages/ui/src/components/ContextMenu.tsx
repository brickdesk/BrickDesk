import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn.js';

export type ContextMenuItem =
  | {
      type: 'separator';
      id: string;
    }
  | {
      type?: 'item';
      id: string;
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    };

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: readonly ContextMenuItem[];
  onClose: () => void;
}

/**
 * 与主题融合的自定义右键菜单（Portal 渲染、边缘智能防溢出、毛玻璃圆角面板）
 */
export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({
    position: 'fixed',
    left: x,
    top: y,
    zIndex: 10000,
    opacity: 0,
  });

  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    const width = el?.offsetWidth ?? 212;
    const height = el?.offsetHeight ?? 260;
    const pad = 8;
    const left = Math.max(pad, Math.min(x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - height - pad));
    setPos({
      position: 'fixed',
      left,
      top,
      zIndex: 10000,
      opacity: 1,
    });
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleClose = () => onClose();

    window.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    return () => {
      window.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
    };
  }, [onClose, open]);

  if (!open || typeof document === 'undefined' || items.length === 0) {
    return null;
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
      className="min-w-[208px] rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)]/95 p-1.5 shadow-[var(--solo-shadow)] backdrop-blur-md transition-opacity duration-100"
    >
      {items.map((item) => {
        if (item.type === 'separator') {
          return (
            <div
              key={item.id}
              role="separator"
              className="my-1 h-px bg-[var(--solo-border)]"
            />
          );
        }
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onSelect();
            }}
            className={cn(
              'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors',
              item.disabled
                ? 'cursor-not-allowed opacity-45 text-[var(--solo-text-subtle)]'
                : item.danger
                  ? 'text-[var(--solo-danger)] hover:bg-[var(--solo-danger-soft)]'
                  : 'text-[var(--solo-text)] hover:bg-[var(--solo-surface-hover)]',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              {item.icon ? (
                <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center opacity-80">
                  {item.icon}
                </span>
              ) : null}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut ? (
              <span className="shrink-0 text-[10.5px] text-[var(--solo-text-subtle)]">
                {item.shortcut}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
