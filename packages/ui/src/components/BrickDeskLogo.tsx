import { useId } from 'react';
import { cn } from '../utils/cn.js';

export interface BrickDeskLogoProps {
  className?: string;
}

/**
 * BrickDesk 拼格统一矢量品牌 Logo（2x2 模块化拼格，与桌面端/插件/网页 Favicon 完全一致）
 */
export function BrickDeskLogo({ className }: BrickDeskLogoProps) {
  const gradId = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={cn('h-7 w-7 shrink-0', className)}
      aria-label="BrickDesk 拼格"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#4338CA" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradId})`} />
      <rect x="13" y="13" width="17" height="17" rx="4.5" fill="#FFFFFF" />
      <rect x="34" y="13" width="17" height="17" rx="4.5" fill="#C7D2FE" />
      <rect x="13" y="34" width="17" height="17" rx="4.5" fill="#C7D2FE" />
      <rect x="34" y="34" width="17" height="17" rx="4.5" fill="#FFFFFF" />
    </svg>
  );
}
