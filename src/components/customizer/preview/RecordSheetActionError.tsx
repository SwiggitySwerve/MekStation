/** @spec openspec/specs/record-sheet-export/spec.md */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IRecordSheetIssue } from './recordSheetIssue';

import { PREVIEW_CONTROL_CLASS } from './previewToolbarStyles';

/** Only the active reading surface can block shared paper actions. */
export const SheetExportBlockContext = React.createContext<
  ((blocked: boolean) => void) | null
>(null);

export const DrawDotsContext = React.createContext<(() => void) | undefined>(
  undefined,
);

interface IRecordSheetActionErrorProps {
  issue: IRecordSheetIssue;
  retryLabel: string;
  onRetry: () => void;
}

/** Keep recovery next to the failed action, outside the scaled artwork. */
export function RecordSheetActionError({
  issue,
  retryLabel,
  onRetry,
}: IRecordSheetActionErrorProps): React.ReactElement {
  const drawDots = React.useContext(DrawDotsContext);
  const report = React.useContext(SheetExportBlockContext);
  React.useEffect(() => {
    if (!report || !issue.blocksExport) return;
    report(true);
    return () => report(false);
  }, [report, issue.blocksExport]);
  return (
    <div
      role="alert"
      className="text-text-theme-primary border-border-theme-subtle flex min-w-0 basis-full flex-wrap items-center gap-2 border-t pt-1 text-left text-[0.8125rem] [overflow-wrap:anywhere]"
    >
      <AppIcon
        name="warning"
        size="inline"
        aria-hidden="true"
        className="text-warning shrink-0"
      />
      <span className="min-w-0 flex-[1_1_9rem]">{issue.message}</span>
      {issue.canDrawDots && drawDots && (
        <button
          type="button"
          className={PREVIEW_CONTROL_CLASS}
          onClick={drawDots}
          title="Draw all armor and structure dots locally for this unit"
        >
          Draw dots
        </button>
      )}
      {issue.retryable && (
        <button
          type="button"
          aria-label={retryLabel}
          className={PREVIEW_CONTROL_CLASS}
          onClick={onRetry}
        >
          Retry
        </button>
      )}
    </div>
  );
}
