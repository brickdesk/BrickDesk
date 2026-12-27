import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn.js';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

export interface SelectProps<T extends string = string> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  ariaLabel?: string;
}

/**
 * 精致自定义下拉选择框（shadcn/ui / Linear 风格，脱离裁剪、自适应上下翻转、完整键盘支持）
 */
export function Select<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择',
  disabled = false,
  className,
  triggerClassName,
  ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((opt) => opt.value === value);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const estimatedHeight = Math.min(options.length * 36 + 10, 260);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    const minWidth = Math.max(rect.width, 132);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - minWidth - 8),
    );

    setMenuStyle({
      position: 'fixed',
      left,
      minWidth,
      maxWidth: Math.min(320, window.innerWidth - 16),
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + gap }
        : { top: rect.bottom + gap }),
      zIndex: 9999,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = options.findIndex((o) => o.value === value);
    setHighlightIdx(idx >= 0 ? idx : 0);
  }, [open, options.length, value]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, options.length]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (highlightIdx >= 0 && options[highlightIdx]) {
        onChange(options[highlightIdx].value);
        setOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setHighlightIdx((prev) => (prev + 1) % Math.max(1, options.length));
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setHighlightIdx(
          (prev) => (prev - 1 + options.length) % Math.max(1, options.length),
        );
      }
    }
  };

  return (
    <div className={cn('relative w-full', className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-[7px] text-left text-[13px] leading-snug transition-all duration-150 outline-none',
          'bg-[var(--solo-surface-elevated)] text-[var(--solo-text)]',
          open
            ? 'border-[var(--solo-accent)] ring-2 ring-[var(--solo-accent-soft)]'
            : 'border-[var(--solo-border)] hover:border-[var(--solo-border-strong)] hover:bg-[var(--solo-surface-hover)]',
          'disabled:cursor-not-allowed disabled:opacity-55',
          triggerClassName,
        )}
      >
        <span
          className={cn(
            'truncate',
            !selected && 'text-[var(--solo-text-subtle)]',
          )}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[var(--solo-text-subtle)] transition-transform duration-150',
            open && 'rotate-180 text-[var(--solo-accent)]',
          )}
        />
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              style={menuStyle}
              className="solo-scroll max-h-64 overflow-y-auto rounded-xl border border-[var(--solo-border-strong)] bg-[var(--solo-surface-elevated)]/95 p-1 shadow-[var(--solo-shadow)] backdrop-blur-md"
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors duration-100',
                      isSelected
                        ? 'bg-[var(--solo-accent-soft)] font-medium text-[var(--solo-accent)]'
                        : isHighlighted
                          ? 'bg-[var(--solo-surface-hover)] text-[var(--solo-text)]'
                          : 'text-[var(--solo-text-muted)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {opt.label}
                    </span>
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--solo-accent)]" />
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
