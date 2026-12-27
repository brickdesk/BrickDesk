import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '@brickdesk/core';
import { cn } from '../utils/cn.js';

export const THEME_CACHE_KEY = 'brickdesk_theme_mode';

interface ThemeContextValue {
  mode: ThemeMode;
  resolvedTheme: 'dark' | 'light';
  setMode: (mode: ThemeMode) => void;
  cycleMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  resolvedTheme: 'dark',
  setMode: () => {},
  cycleMode: () => {},
});

function getSystemTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

export interface ThemeProviderProps {
  children: ReactNode;
  value?: ThemeMode;
  defaultMode?: ThemeMode;
  onChange?: (mode: ThemeMode) => void;
}

export function ThemeProvider({
  children,
  value,
  defaultMode = 'system',
  onChange,
}: ThemeProviderProps) {
  const [internalMode, setInternalMode] = useState<ThemeMode>(defaultMode);
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(getSystemTheme);

  const mode = value ?? internalMode;
  const resolvedTheme: 'dark' | 'light' =
    mode === 'system' ? systemTheme : mode;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const handler = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'light' : 'dark');
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    try {
      localStorage.setItem(THEME_CACHE_KEY, mode);
    } catch {
      // 隐私模式下忽略缓存写入
    }
  }, [mode, resolvedTheme]);

  const setMode = useCallback(
    (next: ThemeMode) => {
      if (value === undefined) {
        setInternalMode(next);
      }
      try {
        localStorage.setItem(THEME_CACHE_KEY, next);
      } catch {
        // 隐私模式下忽略缓存写入
      }
      onChange?.(next);
    },
    [onChange, value],
  );

  const cycleMode = useCallback(() => {
    const order: readonly ThemeMode[] = ['system', 'light', 'dark'];
    const idx = order.indexOf(mode);
    const next = order[(idx + 1) % order.length] ?? 'system';
    setMode(next);
  }, [mode, setMode]);

  const ctx = useMemo(
    () => ({ mode, resolvedTheme, setMode, cycleMode }),
    [mode, resolvedTheme, setMode, cycleMode],
  );

  return <ThemeContext.Provider value={ctx}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export interface ThemeToggleButtonProps {
  className?: string;
  showLabel?: boolean;
}

export function ThemeToggleButton({
  className,
  showLabel = false,
}: ThemeToggleButtonProps) {
  const { mode, cycleMode } = useTheme();
  const label =
    mode === 'dark' ? '暗黑' : mode === 'light' ? '浅色' : '跟随系统';
  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;

  return (
    <button
      type="button"
      onClick={cycleMode}
      title={`当前主题：${label}（点击切换）`}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border border-[var(--solo-border)] bg-[var(--solo-surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--solo-text-muted)] transition-colors hover:border-[var(--solo-border-strong)] hover:bg-[var(--solo-surface-hover)] hover:text-[var(--solo-text)]',
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {showLabel ? <span>{label}</span> : null}
    </button>
  );
}
