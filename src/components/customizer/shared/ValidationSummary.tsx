import React, { useMemo } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import { UnitValidationState } from '@/hooks/useUnitValidation';
import { IUnitValidationError } from '@/types/validation/UnitValidationInterfaces';
import {
  getPrimaryFixTab,
  getTabForCategory,
} from '@/utils/validation/validationNavigation';

import styles from '../CustomizerWorkbench.module.css';
import { focusTabPanel } from '../tabs/customizerTabPanel';
import { BUILD_STATE_TINT_CLASS, BuildStatusLabel } from './BuildStatusLabel';
import {
  getBuildStatusSummary,
  noteText,
  type BuildState,
} from './buildStatusSummary';
import { useBuildStatusPanel } from './useBuildStatusPanel';
import { ValidationSummaryPanel } from './ValidationSummaryPanel';
import {
  flattenErrors,
  previewIssueHeading,
  type FixDestination,
  type ValidationIssue,
  type ValidationNote,
} from './ValidationSummaryRows';

interface ValidationSummaryProps {
  validation: UnitValidationState;
  /** Plain tab change, used for notes and alternative fix tabs. */
  onNavigate?: (tabId: CustomizerTabId) => void;
  /** Issue-aware navigation to the issue's own tab (focuses what it names). */
  onIssueNavigate?: (issue: IUnitValidationError) => void;
  maxItems?: number;
  className?: string;
  unitName?: string;
  /**
   * Readout warnings (e.g. running hot), listed after the rule warnings.
   * With nothing else to report the button reads as the item itself, e.g.
   * "Runs Hot +11".
   */
  notes?: readonly ValidationNote[];
  /** Extra status shown at the foot of the panel (e.g. save state). */
  details?: React.ReactNode;
  /**
   * Phone chip in the stat strip: a severity shape and count for each group
   * ("⊗ 1 · ⚠ 2"), or the lone readout item ("⚠ Runs Hot +11"). The
   * accessible name and tooltip keep the full words.
   */
  compact?: boolean;
  /** On a phone this is also the sheet's only issue-review trigger. */
  preview?: boolean;
  /**
   * Raise to open the panel from elsewhere (the tab issue notice's "Show all
   * issues"); the panel opens on every change, never on first render.
   */
  openRequest?: number;
}

const NO_NOTES: readonly ValidationNote[] = [];

const buttonClass =
  'focus-visible:outline-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-md border font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-[-2px]';
/** 13px at the default text size; rem so a larger browser text size scales it. */
const sizeClass = 'px-3 text-[0.8125rem]';
/**
 * Phone: a 44px chip filling its stat-strip column, 13px text at most. The
 * column keeps its width at every font size, so larger text would only cut the
 * label. A label that is still too long truncates; the accessible name and
 * tooltip keep the full words.
 */
// Tight 2px gaps and 3px sides let "Runs Hot +11" fit beside its icon and
// chevron at 390px.
const compactSizeClass =
  'h-[44px] w-full overflow-hidden !gap-0.5 !px-[3px] !py-0';
// The narrowest phones stack the label in a smaller column.
const stripTextClass =
  '!text-[min(0.8125rem,13px)] max-[359px]:!text-[min(0.8125rem,12px)]';
/**
 * Preview: the chip shares the section bar with the section switch, so at
 * large text it may shrink (label first) but never takes more than about
 * half the bar. Its natural width is well under the cap at the default size.
 * Its text follows the reader's text size, since it has room to grow.
 */
const previewGroupClass = 'max-w-[55%] shrink';
const previewChipClass = '!shrink !text-[0.8125rem]';

export function ValidationSummary({
  validation,
  onNavigate,
  onIssueNavigate,
  maxItems = 5,
  className = '',
  unitName = 'Unit',
  notes = NO_NOTES,
  details,
  compact = false,
  preview = false,
  openRequest = 0,
}: ValidationSummaryProps): React.ReactElement | null {
  const issues = useMemo(
    () => flattenErrors(validation.result),
    [validation.result],
  );
  const summary = useMemo(
    () =>
      getBuildStatusSummary(
        {
          errorCount: validation.errorCount,
          warningCount: validation.warningCount,
          infoCount: validation.infoCount,
        },
        notes,
      ),
    [
      validation.errorCount,
      validation.warningCount,
      validation.infoCount,
      notes,
    ],
  );
  const hasIssues =
    validation.errorCount + validation.warningCount + validation.infoCount > 0;
  const busy = validation.isLoading || validation.isValidating;
  const staticStatus =
    !hasIssues &&
    (busy ||
      !validation.isValid ||
      (notes.length === 0 && details === undefined));
  const { open, root, trigger, toggle, close, showAll, panelProps } =
    useBuildStatusPanel(openRequest, staticStatus && busy);
  if (staticStatus) {
    // The same chip frame as the status button: green with its check when
    // Ready, neutral while checking.
    const ready = !busy && validation.isValid;
    // In the preview section bar it shares the issue button's cap, never the
    // whole bar; elsewhere on phone it fills its stat-strip column.
    const sizing =
      preview && compact
        ? `${previewGroupClass} min-w-0`
        : `shrink-0 ${compact ? 'w-full' : ''}`;
    return (
      <span
        data-build-status={ready ? 'ready' : undefined}
        className={`${styles.buildStatusStatic} inline-flex min-h-[44px] ${sizing} items-center gap-1.5 rounded-md border px-3 text-[0.8125rem] font-semibold whitespace-nowrap ${ready ? BUILD_STATE_TINT_CLASS.ready : 'border-border-theme bg-surface-base'} ${compact ? 'justify-center !px-1 !text-[0.8125rem]' : ''} ${ready ? 'text-text-theme-primary' : 'text-text-theme-secondary'} ${className}`}
        role="status"
      >
        {busy ? (
          'Checking\u2026'
        ) : validation.isValid ? (
          <>
            <AppIcon
              name="check"
              size="inline"
              aria-hidden="true"
              className="text-green-400"
            />{' '}
            Ready
          </>
        ) : (
          'Validation Pending'
        )}
      </span>
    );
  }

  const shown = showAll ? issues : issues.slice(0, maxItems);
  const state: BuildState = summary.state;
  const noteNames = notes.map(noteText).join(', ');
  // The full summary, the readout warnings by name when the headline only
  // counts them, and what the button opens.
  const previewHeading =
    preview && state !== 'ready'
      ? previewIssueHeading(summary, issues[0], notes)
      : undefined;
  const ariaLabel = previewHeading
    ? `Review issues. ${previewHeading}. ${summary.panelHeading}. ${unitName}`
    : `${unitName}: ${summary.panelHeading}${
        noteNames && !summary.headlineNote ? ` (${noteNames})` : ''
      }, ${summary.state === 'error' || summary.state === 'warning' ? 'show issues' : 'show checks'}`;

  // One "Go to" link per issue, the tab that fixes it first: the same link
  // the Overview readiness row offers for it, so the two lists match.
  const issueDestinations = (issue: ValidationIssue): FixDestination[] => {
    if (!onNavigate && !onIssueNavigate) return [];
    const ownTab = getTabForCategory(issue.error.category);
    const tabId = getPrimaryFixTab(issue.error.category);
    return [
      {
        tabId,
        onSelect: () => {
          close();
          if (onIssueNavigate && (tabId === ownTab || !onNavigate)) {
            onIssueNavigate(issue.error);
          } else {
            onNavigate?.(tabId);
            focusTabPanel(tabId);
          }
        },
      },
    ];
  };
  const noteDestinations = (note: ValidationNote): FixDestination[] =>
    onNavigate
      ? [
          {
            tabId: note.tabId,
            onSelect: () => {
              close();
              onNavigate(note.tabId);
              focusTabPanel(note.tabId);
            },
          },
        ]
      : [];

  return (
    <div
      ref={root}
      role="group"
      className={`flex min-w-0 items-center ${preview && compact ? previewGroupClass : 'shrink-0'} ${className}`}
      aria-label="Unit validation"
      aria-busy={validation.isValidating}
    >
      <button
        ref={trigger}
        type="button"
        data-build-status={state}
        aria-label={ariaLabel}
        title={
          previewHeading ??
          (summary.headlineNote
            ? noteNames
            : compact
              ? summary.headline
              : undefined)
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelProps.id : undefined}
        onClick={toggle}
        className={`${buttonClass} ${BUILD_STATE_TINT_CLASS[state]} ${styles.buildStatusChip} ${compact ? compactSizeClass : sizeClass} ${compact ? (preview ? previewChipClass : stripTextClass) : ''}`}
      >
        <BuildStatusLabel summary={summary} compact={compact} />
        {/* Phone: the chip ends in its own › (see BuildStatusLabel). */}
        {!compact && (
          <AppIcon
            name="chevron-down"
            size="inline"
            aria-hidden="true"
            className="text-text-theme-secondary shrink-0"
          />
        )}
      </button>
      {open && (
        <ValidationSummaryPanel
          {...panelProps}
          summary={summary}
          unitName={unitName}
          notes={notes}
          shown={shown}
          validationUnavailable={
            !validation.result && !validation.isValid && !busy
          }
          totalIssues={issues.length}
          details={details}
          issueDestinations={issueDestinations}
          noteDestinations={noteDestinations}
        />
      )}
    </div>
  );
}
