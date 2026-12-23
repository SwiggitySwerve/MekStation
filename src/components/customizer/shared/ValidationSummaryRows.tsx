import React from 'react';

import type { UnitValidationState } from '@/hooks/useUnitValidation';

import { AppIcon } from '@/components/ui/AppIcon';
import { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import {
  IUnitValidationError,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import { formatTons } from '@/utils/formatting';
import { plural } from '@/utils/formatting/plural';
import { getTabLabel } from '@/utils/validation/validationNavigation';

import {
  BUILD_STATUS_KIND_TEXT_CLASS,
  BuildStateIcon,
  SeverityIcon,
} from './BuildStatusLabel';
import {
  BUILD_STATUS_GROUPS,
  BUILD_STATUS_SEPARATOR,
  noteText,
  type BuildStatusKind,
  type BuildStatusSummary,
  type ValidationNote,
} from './buildStatusSummary';
import { type ValidationIconSeverity } from './ValidationIssueIcon';
import {
  formatValidationMessage,
  overweightHeading,
} from './validationMessageFormatting';

export interface ValidationIssue {
  error: IUnitValidationError;
  severity: ValidationIconSeverity;
  critical?: boolean;
  /** Family adapters can supply values directly from a typed rule result. */
  description?: ReturnType<typeof describeIssue>;
  fixTab?: CustomizerTabId;
}

/** Info-level rule results are listed, and styled, as notes. */
export function issueKind(severity: ValidationIconSeverity): BuildStatusKind {
  return severity === 'info' ? 'note' : severity;
}

const ITEM_LABEL = Object.fromEntries(
  BUILD_STATUS_GROUPS.map((group) => [group.kind, group.itemLabel]),
) as Record<BuildStatusKind, string>;

export { noteText };
export type { ValidationNote };

export { plural };

const SEVERITY_ORDER: Record<ValidationIconSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

/** Every rule result as one list: errors (critical first), warnings, infos. */
export function flattenErrors(
  result: UnitValidationState['result'],
): ValidationIssue[] {
  return (result?.results ?? [])
    .flatMap<ValidationIssue>((result) => [
      ...result.errors.map((error) => ({
        error,
        severity: 'error' as const,
        critical: error.severity === UnitValidationSeverity.CRITICAL_ERROR,
      })),
      ...result.warnings.map((error) => ({
        error,
        severity: 'warning' as const,
      })),
      ...result.infos.map((error) => ({ error, severity: 'info' as const })),
    ])
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        Number(Boolean(b.critical)) - Number(Boolean(a.critical)),
    );
}

const OVERWEIGHT_MESSAGE = /exceeds maximum tonnage by ([\d.]+) t\b/i;
/**
 * The one fix sentence for an overweight unit, used by the status panel (in
 * place of the rule's own suggestion) and the Overview readiness row.
 */
export const OVERWEIGHT_FIX = 'Remove equipment or armor.';
/** Messages this short read well as the heading itself. */
const HEADING_MESSAGE_LENGTH = 64;

/**
 * Plain heading for a rule result plus the explanation shown beneath it.
 * Wording only: the amount comes from the rule's own message, never
 * recomputed here. Short single-sentence messages are their own heading.
 * Overweight states its amount once, in the heading (no full stop, like the
 * other headings), so its body is only the fix (`OVERWEIGHT_FIX`, the same
 * sentence the readiness row ends with) instead of repeating the amount.
 */
export function describeIssue(error: IUnitValidationError): {
  heading: string;
  explanation?: string;
  /** Replaces the rule's own suggestion with the shared fix sentence. */
  fix?: string;
} {
  const message = formatValidationMessage(error.message.trim());
  const overweight = OVERWEIGHT_MESSAGE.exec(message);
  if (overweight)
    return {
      heading: overweightHeading(formatTons(Number(overweight[1]))),
      fix: OVERWEIGHT_FIX,
    };
  if (
    message.length <= HEADING_MESSAGE_LENGTH &&
    !/[.!?]\s/.test(message) &&
    message.length > 0
  )
    return {
      heading: /\d+\.\d{1,2} t\b/.test(message)
        ? message
        : message.replace(/\.$/, ''),
    };
  return {
    heading:
      error.ruleName.replace(/\s+(Validation|Check)$/i, '').trim() ||
      error.category,
    explanation: message,
  };
}

/**
 * Heading of a readout warning ("Runs 11 heat over dissipation"). With
 * `describeIssue`, the one source of issue titles for the panel and the
 * Overview readiness rows, so one issue never goes by two names.
 */
export function noteHeading(note: ValidationNote): string {
  return note.heading ?? noteText(note);
}

/** Preview names the same first issue whether its trigger is in the header or a banner. */
export function previewIssueHeading(
  summary: BuildStatusSummary,
  first: ValidationIssue | undefined,
  notes: readonly ValidationNote[],
): string {
  if (
    summary.state === 'warning' &&
    first?.severity !== 'warning' &&
    notes[0]
  ) {
    return noteHeading(notes[0]);
  }
  return first ? describeIssue(first.error).heading : 'Validation unavailable';
}

/** Keep the unit name and Build Status as the dialog name. The visible header leads with the verdict. */
export function ValidationPanelHeader({
  titleId,
  unitName,
  children,
  onClose,
}: {
  titleId: string;
  unitName: string;
  children: React.ReactNode;
  onClose: () => void;
}): React.ReactElement {
  return (
    <div className="border-border-theme flex min-h-[44px] shrink-0 items-center justify-between gap-[6px] border-b pl-[16px]">
      <h3 id={titleId} className="sr-only">
        <span
          title={unitName}
          className="text-text-theme-muted block truncate text-xs leading-4"
        >
          {unitName}
        </span>{' '}
        <span className="text-text-theme-primary block text-sm leading-5 font-semibold">
          Build Status
        </span>
      </h3>
      {children}
      <button
        type="button"
        data-validation-close
        aria-label="Close validation issues"
        onClick={onClose}
        className="focus-visible:outline-text-theme-primary hover:bg-surface-raised h-[44px] w-[44px] shrink-0 rounded !p-0 text-lg focus-visible:outline-2"
      >
        <AppIcon name="close" size="inline" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Always count the issues here. The row below names a lone readout. */
function summaryChips(
  summary: BuildStatusSummary,
): { kind: BuildStatusKind | 'ready'; text: string }[] {
  if (summary.state === 'ready') return [{ kind: 'ready', text: 'Ready' }];
  return summary.parts.map(({ kind, text }) => ({ kind, text }));
}

/**
 * The panel's verdict line: a "Not Legal" / "Legal" label, then the counts in
 * the status button's own format ("2 errors \u00b7 1 warning", each in its
 * severity colour), so the button and the panel never show one count two
 * ways. Counts never break inside; when the panel is narrow they wrap as
 * whole units. The hidden separators keep the accessible text equal to the
 * summary heading ("Not Legal \u00b7 1 error \u00b7 2 warnings").
 */
export function ValidationSummaryLine({
  id,
  summary,
}: {
  id: string;
  summary: BuildStatusSummary;
}): React.ReactElement {
  return (
    <p
      id={id}
      className="flex min-w-0 flex-wrap items-center gap-x-[6px] gap-y-0.5 py-[6px] tabular-nums"
    >
      <span className="flex items-center gap-[6px] text-base leading-tight font-semibold">
        <BuildStateIcon
          state={summary.verdict === 'Legal' ? 'ready' : 'error'}
        />
        {summary.verdict}
      </span>
      {summaryChips(summary).map((chip) => (
        <span key={chip.kind} className="inline-flex items-center gap-[6px]">
          <span className="text-text-theme-secondary">
            {BUILD_STATUS_SEPARATOR}
          </span>
          <span
            data-build-status-part={chip.kind}
            className={`text-sm leading-tight font-medium whitespace-nowrap ${
              chip.kind === 'ready'
                ? 'text-green-400'
                : BUILD_STATUS_KIND_TEXT_CLASS[chip.kind]
            }`}
          >
            {chip.text}
          </span>
        </span>
      ))}
    </p>
  );
}
/**
 * Label above each severity group in the panel: the group name in its
 * severity color, then the one-line meaning of the group.
 */
export function ValidationGroupHeading({
  kind,
}: {
  kind: BuildStatusKind;
}): React.ReactElement {
  const group = BUILD_STATUS_GROUPS.find((entry) => entry.kind === kind)!;
  return (
    <h4 data-severity-group={kind} className="sr-only">
      <span
        className={`text-xs font-semibold tracking-wider uppercase ${BUILD_STATUS_KIND_TEXT_CLASS[kind]}`}
      >
        {group.title}
      </span>{' '}
      <span className="text-text-theme-secondary">
        {'\u2014'} {group.definition}
      </span>
    </h4>
  );
}

/**
 * Where a correction goes: a shared customizer tab (labelled from the route
 * table), or a family editor control, which names its own tab and field.
 */
export type FixDestination =
  | { tabId: CustomizerTabId; label?: undefined; onSelect: () => void }
  | { tabId: string; label: string; onSelect: () => void };

/**
 * Quiet 44px text button (label and arrow, no fill or outline until hover or
 * focus) that takes the user to a tab that can fix an item. It stays lighter
 * than the issue text above it.
 */
function FixButton({
  destination,
  describedBy,
}: {
  destination: FixDestination;
  describedBy: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      data-validation-fix={destination.tabId}
      aria-describedby={describedBy}
      onClick={destination.onSelect}
      className="text-text-theme-secondary focus-visible:outline-text-theme-primary ml-auto inline-flex min-h-[44px] max-w-full min-w-[44px] shrink-0 items-center justify-end gap-0.5 rounded border border-transparent !p-0 text-right !text-[0.8125rem] font-medium [overflow-wrap:normal] after:absolute after:inset-0 focus-visible:outline-2"
    >
      <span className="min-w-0">
        <span className="sr-only">Go to </span>
        {destination.label === undefined
          ? getTabLabel(destination.tabId)
          : destination.label}
      </span>
      <AppIcon name="chevron-right" size="inline" aria-hidden="true" />
    </button>
  );
}

/**
 * The single correction button extends over the row, including its
 * explanation. The link can wrap below the text on a narrow screen.
 * A separate disclosure stays outside the link's hit area.
 */
function BuildStatusItem({
  kind,
  icon,
  severityLabel,
  heading,
  explanation,
  breakdown,
  suggestion,
  destinations,
  headingId,
}: {
  kind: 'issue' | 'note';
  icon: React.ReactNode;
  severityLabel: string;
  heading: string;
  explanation?: string;
  breakdown?: ValidationNote['breakdown'];
  suggestion?: string;
  destinations: readonly FixDestination[];
  headingId: string;
}): React.ReactElement {
  return (
    <li
      data-validation-issue={kind === 'issue' ? '' : undefined}
      data-validation-note={kind === 'note' ? '' : undefined}
      className="border-border-theme-subtle has-[button]:hover:bg-surface-raised focus-within:bg-surface-raised border-b px-[16px] py-[6px] text-left [overflow-wrap:anywhere] tabular-nums last:border-b-0"
    >
      <div className="relative flex min-h-[44px] flex-wrap items-center gap-x-[8px]">
        <div className="flex min-w-0 flex-1 basis-[10.5rem] items-start gap-[8px]">
          <span className="flex h-5 shrink-0 items-center">{icon}</span>
          <div className="min-w-0 flex-1">
            <h5
              id={headingId}
              className="text-text-theme-primary text-sm leading-5 font-semibold"
            >
              <span className="sr-only">{severityLabel}: </span>
              {heading}
            </h5>
            {(explanation || suggestion) && (
              <p className="text-text-theme-secondary text-[0.8125rem] leading-[1.125rem]">
                {breakdown?.figures ??
                  [explanation, suggestion].filter(Boolean).join(' ')}
              </p>
            )}
          </div>
        </div>
        {destinations[0] && (
          <FixButton destination={destinations[0]} describedBy={headingId} />
        )}
      </div>
      {breakdown && (
        <details className="ml-[24px] text-[0.8125rem] leading-snug">
          <summary className="text-text-theme-secondary min-h-[44px] cursor-pointer content-center font-medium">
            {breakdown.label}
          </summary>
          <p className="pb-2">
            {[explanation, suggestion].filter(Boolean).join(' ')}
          </p>
        </details>
      )}
    </li>
  );
}

/**
 * A readout warning (running hot): listed and styled as a warning, though
 * it is not a validation result.
 */
export function ValidationNoteRow({
  note,
  headingId,
  destinations,
}: {
  note: ValidationNote;
  headingId: string;
  destinations: readonly FixDestination[];
}): React.ReactElement {
  return (
    <BuildStatusItem
      kind="note"
      icon={<SeverityIcon kind="warning" />}
      severityLabel={ITEM_LABEL.warning}
      heading={noteHeading(note)}
      breakdown={note.breakdown}
      explanation={note.message}
      suggestion={note.suggestion}
      destinations={destinations}
      headingId={headingId}
    />
  );
}

export function ValidationIssueRow({
  issue,
  headingId,
  destinations,
}: {
  issue: ValidationIssue;
  headingId: string;
  destinations: readonly FixDestination[];
}): React.ReactElement {
  const { heading, explanation, fix } =
    issue.description ?? describeIssue(issue.error);
  return (
    <BuildStatusItem
      kind="issue"
      icon={<SeverityIcon kind={issueKind(issue.severity)} />}
      severityLabel={
        issue.critical
          ? 'Critical error'
          : ITEM_LABEL[issueKind(issue.severity)]
      }
      heading={heading}
      explanation={explanation}
      suggestion={
        fix ??
        (issue.error.suggestion
          ? formatValidationMessage(issue.error.suggestion)
          : undefined)
      }
      destinations={destinations}
      headingId={headingId}
    />
  );
}
