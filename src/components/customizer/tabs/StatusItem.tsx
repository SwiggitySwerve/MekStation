import React from 'react';

import styles from '../CustomizerWorkbench.module.css';

export type StatusLevel = 'normal' | 'warning' | 'error' | 'success';

interface StatusItemProps {
  label: React.ReactNode;
  className?: string;
  value: string | number;
  subValue?: string;
  status?: StatusLevel;
  /** Hover text, e.g. why a value is unavailable. */
  title?: string;
  /** Share of a budget in use, 0 to 1; draws the bar under the value. */
  fill?: number;
}

/** A settled value reads like any other number; colour marks a problem only. */
const STATUS_COLORS: Record<StatusLevel, string> = {
  normal: 'text-text-theme-primary',
  warning: 'text-warning',
  error: 'text-red-400',
  success: 'text-text-theme-primary',
};

/** "31.0 t" of "50.0 t" reads "31.0 / 50.0 t": the unit is named once. */
export function budgetText(
  used: string,
  max: string,
): { value: string; subValue: string } {
  const unit = / \S+$/.exec(max)?.[0];
  return {
    value: unit && used.endsWith(unit) ? used.slice(0, -unit.length) : used,
    subValue: `/ ${max}`,
  };
}

/**
 * Keep each statistic within the visible editor, including on phones whose
 * outer workspace clips overflow. Keep a single row when space permits.
 */
export function UnitStatusBar({
  children,
  className = '',
  testId,
  fiveColumns = false,
}: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
  fiveColumns?: boolean;
}): React.ReactElement {
  // The five personnel stats can share space according to the longest word
  // in each item. With less room, put three on the first line and two below.
  const singleRow = fiveColumns && React.Children.count(children) === 5;
  const columns = singleRow
    ? '@container flex flex-wrap max-md:[&>*]:grow max-md:[&>*]:[overflow-wrap:normal] @max-[24rem]:[&>*]:basis-[30%] @[24rem]:max-md:[&>*]:basis-0'
    : 'grid grid-cols-3 md:flex md:flex-wrap';
  return (
    <div
      role="group"
      aria-label="Unit statistics"
      data-testid={testId}
      className={`bg-surface-base border-border-theme border-b [overflow-wrap:anywhere] ${styles.unitStats} ${columns} ${className}`}
    >
      {children}
    </div>
  );
}

/** One "LABEL value" pair of the strip, drawn like the BattleMech readouts. */
export function StatusItem({
  label,
  className = '',
  value,
  subValue,
  status = 'normal',
  title,
  fill,
}: StatusItemProps): React.ReactElement {
  return (
    <div className={`${styles.unitStat} ${className}`} title={title}>
      <span className="text-text-theme-secondary text-xs leading-[14px] font-medium tracking-wide uppercase">
        {label}
      </span>
      <span
        className={`text-[15px] leading-6 font-bold tabular-nums md:text-lg ${STATUS_COLORS[status]}`}
      >
        {value}
      </span>
      {subValue && (
        <span className="text-text-theme-secondary text-[13px] leading-[14px] tabular-nums">
          {subValue}
        </span>
      )}
      <span
        aria-hidden="true"
        className={
          fill === undefined
            ? styles.budgetSpacer
            : `${styles.budgetTrack} ${styles.unitStatBar}`
        }
      >
        {fill !== undefined && (
          <span
            className={styles.budgetFill}
            data-status={status}
            style={{ width: `${Math.min(1, Math.max(0, fill)) * 100}%` }}
          />
        )}
      </span>
    </div>
  );
}
