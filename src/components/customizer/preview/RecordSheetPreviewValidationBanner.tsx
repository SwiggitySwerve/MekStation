/**
 * The sheet calls out the first item in Build Status. Its button opens that
 * same panel so fixes and individual equipment targets stay in one place.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 * @spec openspec/specs/unit-info-banner/spec.md
 */
import React from 'react';

import type { UnitValidationState } from '@/hooks/useUnitValidation';

import { AppIcon } from '@/components/ui/AppIcon';

import { BuildStateIcon } from '../shared/BuildStatusLabel';
import {
  getBuildStatusSummary,
  type ValidationNote,
} from '../shared/buildStatusSummary';
import {
  describeIssue,
  flattenErrors,
  noteHeading,
} from '../shared/ValidationSummaryRows';

interface IPreviewReviewProps {
  validation: UnitValidationState;
  notes: readonly ValidationNote[];
  onReview: () => void;
}

export function RecordSheetPreviewValidationBanner({
  validation,
  notes,
  onReview,
}: IPreviewReviewProps): React.ReactElement | null {
  const summary = getBuildStatusSummary(validation, notes);
  if (
    summary.state === 'ready' ||
    validation.isLoading ||
    validation.isValidating
  )
    return null;

  const [first] = flattenErrors(validation.result);
  const leadWithNote =
    summary.state === 'warning' && first?.severity !== 'warning' && notes[0];
  const title = leadWithNote
    ? noteHeading(leadWithNote)
    : first
      ? describeIssue(first.error).heading
      : 'Validation unavailable';

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Review issues. ${title}. ${summary.panelHeading}`}
      onClick={onReview}
      className="bg-surface-raised/80 border-border-theme-subtle text-text-theme-primary hover:bg-surface-raised focus-visible:outline-accent flex min-h-11 w-full shrink-0 items-center gap-2 border-b !px-3 !py-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
    >
      <BuildStateIcon state={summary.state} />
      <span className="min-w-0 flex-1 truncate font-medium" title={title}>
        {title}
      </span>
      <span className="shrink-0 underline underline-offset-2">
        Review issues
      </span>
      <AppIcon name="chevron-right" size="inline" aria-hidden="true" />
    </button>
  );
}
