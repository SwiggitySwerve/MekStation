import React from 'react';

import { useDeviceType } from '@/hooks/useDeviceType';

import type { BuildStatusSummary } from './buildStatusSummary';

import {
  BUILD_STATE_TINT_CLASS,
  BuildStateIcon,
  BuildStatusLabel,
} from './BuildStatusLabel';

interface BuildStatusChipProps extends React.ComponentPropsWithRef<'button'> {
  readonly summary: BuildStatusSummary;
  /** Shown instead of the counts while the rules cannot finish. */
  readonly pendingText?: string;
}

/** The checks button at the end of the section bar: "Ready" or what is wrong. */
export function BuildStatusChip({
  summary,
  pendingText,
  className = '',
  ...button
}: BuildStatusChipProps): React.ReactElement {
  const { isMobile } = useDeviceType();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={`focus-visible:outline-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border px-2! text-[0.8125rem] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-[-2px] md:flex-1 md:justify-start md:px-3! ${BUILD_STATE_TINT_CLASS[pendingText ? 'warning' : summary.state]} ${className}`}
      {...button}
    >
      {pendingText ? (
        <>
          <BuildStateIcon state="warning" />
          <span className="text-warning">{pendingText}</span>
        </>
      ) : (
        <BuildStatusLabel summary={summary} compact={isMobile} />
      )}
    </button>
  );
}
