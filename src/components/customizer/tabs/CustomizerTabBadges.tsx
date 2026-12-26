/**
 * Customizer tab validation badge
 *
 * The error/warning count badge rendered inside a CustomizerTabs button.
 */

import React from 'react';

import { SeverityIcon } from '@/components/customizer/shared/BuildStatusLabel';
import { buildStatusCountText } from '@/components/customizer/shared/buildStatusSummary';
import { TabValidationCounts } from '@/utils/validation/validationNavigation';

import workbenchStyles from '../CustomizerWorkbench.module.css';
import { tooltipFor, type BadgeTooltip } from './TabIssueTooltip';

/** "2 errors, 1 warning" for a section tab's badge and description. */
function sectionCountsText(counts: TabValidationCounts | undefined): string {
  if (!counts) return '';
  return [
    counts.errors > 0 ? buildStatusCountText('error', counts.errors) : '',
    counts.warnings > 0 ? buildStatusCountText('warning', counts.warnings) : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function badgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

interface SectionValidationBadgeProps {
  tabId: string;
  label: string;
  counts: TabValidationCounts | undefined;
  issueLines: string[];
  /** Id of the screen-reader description the tab button points at. */
  validationId: string;
  onTooltipChange: (tooltip: BadgeTooltip | null) => void;
}

/**
 * Validation badges: one pill shape for both severities, so the symbol and
 * the count carry the meaning, never color or outline alone. Errors show the
 * crossed circle on red, warnings the triangle on orange, each before its
 * count. The symbols are decorative; the badge's accessible name keeps the
 * full words ("Equipment: 1 error"). On content-sized tabs the slot keeps its
 * width when the counts clear; equal-width desktop tabs hide the empty slot so
 * their labels stay centred.
 */
export function SectionValidationBadge({
  tabId,
  label,
  counts,
  issueLines,
  validationId,
  onTooltipChange,
}: SectionValidationBadgeProps): React.ReactElement {
  const countsText = sectionCountsText(counts);
  const issueText = issueLines.join('. ');
  return (
    <span
      className={workbenchStyles.sectionValidationDot}
      data-severity={
        counts?.errors ? 'error' : counts?.warnings ? 'warning' : undefined
      }
      data-tab-badge
      role={countsText ? 'img' : undefined}
      aria-label={countsText ? `${label}: ${countsText}` : undefined}
      title={
        countsText && issueLines.length === 0
          ? `${label}: ${countsText}`
          : undefined
      }
      onPointerEnter={(event) => {
        if (issueLines.length > 0)
          onTooltipChange(tooltipFor(tabId, issueLines, event.currentTarget));
      }}
      onPointerLeave={() => onTooltipChange(null)}
    >
      {counts && counts.errors > 0 && (
        <span
          aria-hidden="true"
          data-section-badge="error"
          className={workbenchStyles.sectionBadge}
        >
          <SeverityIcon kind="error" />
          {badgeCount(counts.errors)}
        </span>
      )}
      {counts && counts.warnings > 0 && (
        <span
          aria-hidden="true"
          data-section-badge="warning"
          className={workbenchStyles.sectionBadge}
        >
          <SeverityIcon kind="warning" />
          {badgeCount(counts.warnings)}
        </span>
      )}
      {countsText && (
        <span id={validationId} className="sr-only">
          {issueText || countsText}
        </span>
      )}
    </span>
  );
}
