import React from 'react';

export type StatusLevel = 'normal' | 'warning' | 'error' | 'success';

interface StatusItemProps {
  label: React.ReactNode;
  className?: string;
  value: string | number;
  subValue?: string;
  status?: StatusLevel;
  /** Hover text, e.g. why a value is unavailable. */
  title?: string;
}

const STATUS_COLORS: Record<StatusLevel, string> = {
  normal: 'text-text-theme-primary',
  warning: 'text-warning',
  error: 'text-red-400',
  success: 'text-green-400',
};

/**
 * Keep each statistic within the visible editor, including on phones whose
 * outer workspace clips overflow. Keep a single row when space permits.
 * @spec openspec/specs/customizer-responsive-layout/spec.md
 */
export function UnitStatusBar({
  children,
  className = '',
  testId,
  compact = false,
  fiveColumns = false,
}: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
  compact?: boolean;
  fiveColumns?: boolean;
}): React.ReactElement {
  // The five personnel stats can share space according to the longest word
  // in each item. With less room, put three on the first line and two below.
  const singleRow = fiveColumns && React.Children.count(children) === 5;
  const columns = singleRow
    ? '@container flex flex-wrap max-md:[&>div]:grow max-md:[&>div]:[overflow-wrap:break-word] @max-[24rem]:[&>div]:basis-[30%] @[24rem]:max-md:[&>div]:basis-0'
    : `grid grid-cols-4 ${fiveColumns ? 'min-[380px]:grid-cols-5' : ''} md:flex md:flex-wrap`;
  const layout = compact
    ? 'flex flex-wrap gap-2 px-3 py-1.5 text-xs'
    : `${columns} text-center [&>div]:px-1 [&>button>div]:px-1 lg:[&>div]:px-3 lg:[&>button>div]:px-3`;
  return (
    <div
      role="group"
      aria-label="Unit statistics"
      data-testid={testId}
      className={`bg-surface-base border-border-theme-subtle items-center justify-between border-b [overflow-wrap:anywhere] ${layout} ${className}`}
    >
      {children}
    </div>
  );
}

export function StatusItem({
  label,
  className = '',
  value,
  subValue,
  status = 'normal',
  title,
}: StatusItemProps): React.ReactElement {
  return (
    <div
      className={`flex flex-col items-center px-3 py-1 ${className}`}
      title={title}
    >
      <span className="text-text-theme-secondary text-[10px] tracking-wide uppercase">
        {label}
      </span>
      <span
        className={`text-sm font-semibold tabular-nums ${STATUS_COLORS[status]}`}
      >
        {value}
      </span>
      {subValue && (
        <span className="text-text-theme-secondary text-[10px]">
          {subValue}
        </span>
      )}
    </div>
  );
}
