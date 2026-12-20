/**
 * Build Status trigger and panel for the aerospace, Battle Armor, infantry and
 * ProtoMech editors. It lists the family's rule results and offers each
 * correction as a button that opens the tab and focuses the control.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 * @spec openspec/specs/unit-info-banner/spec.md
 */

import React, { useMemo } from 'react';

import { StatusItem } from '../tabs/StatusItem';
import { BuildStateIcon } from './BuildStatusLabel';
import { getBuildStatusSummary } from './buildStatusSummary';
import {
  familyBuildStatus,
  familyFieldDestinationLabel,
  toFamilyValidationIssue,
  type IFamilyBuildField,
  type IFamilyBuildIssue,
} from './familyBuildGuidance';
import { useBuildStatusPanel } from './useBuildStatusPanel';
import { ValidationSummaryPanel } from './ValidationSummaryPanel';
import {
  type FixDestination,
  type ValidationIssue,
} from './ValidationSummaryRows';

interface IFamilyBuildStatusProps {
  /** Family name read by assistive technology ("Battle Armor"). */
  readonly familyLabel: string;
  readonly unitName: string;
  readonly issues: readonly IFamilyBuildIssue[];
  /** Opens the field's tab and focuses its control. */
  readonly onNavigate?: (field: IFamilyBuildField) => void;
  readonly compact?: boolean;
  readonly className?: string;
}

const COMPACT_CLASS = {
  error: 'text-red-400',
  warning: 'text-warning',
  success: 'text-text-theme-secondary',
  normal: 'text-text-theme-secondary',
} as const;

export function FamilyBuildStatus({
  familyLabel,
  unitName,
  issues,
  onNavigate,
  compact = false,
  className = '',
}: IFamilyBuildStatusProps): React.ReactElement {
  const panel = useBuildStatusPanel();
  const status = familyBuildStatus(issues);
  const entries = useMemo(
    () =>
      issues.map((issue) => ({
        issue: toFamilyValidationIssue(issue),
        field: issue.field,
      })),
    [issues],
  );
  const shown = entries.map((entry) => entry.issue);
  const destinations = (item: ValidationIssue): FixDestination[] => {
    const field = entries.find((entry) => entry.issue === item)?.field;
    if (!field || !onNavigate) return [];
    return [
      {
        tabId: field.tabId,
        label: familyFieldDestinationLabel(field),
        onSelect: () => {
          panel.close();
          onNavigate(field);
        },
      },
    ];
  };
  const first = issues[0]?.message;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Review ${familyLabel} checks, ${status.text}`}
        title={first}
        data-family-checks
        ref={panel.trigger}
        aria-expanded={panel.open}
        aria-controls={panel.open ? panel.panelProps.id : undefined}
        onClick={panel.toggle}
        className={`hover:bg-surface-hover focus-visible:outline-accent-theme min-h-11 rounded !p-0 focus-visible:outline-2 ${className}`}
      >
        {compact ? (
          <span
            className={`inline-flex items-center gap-1 ${COMPACT_CLASS[status.status]}`}
          >
            <BuildStateIcon
              state={
                status.status === 'error'
                  ? 'error'
                  : status.status === 'warning'
                    ? 'warning'
                    : 'ready'
              }
            />
            Checks · {status.text}
          </span>
        ) : (
          <StatusItem
            label="Checks"
            value={status.text}
            subValue={status.status === 'success' ? 'Details' : 'Review'}
            status={status.status}
          />
        )}
      </button>
      {panel.open && (
        <ValidationSummaryPanel
          {...panel.panelProps}
          summary={getBuildStatusSummary(
            {
              errorCount: status.errorCount,
              warningCount: status.warningCount,
              infoCount: 0,
            },
            [],
          )}
          unitName={unitName}
          notes={[]}
          shown={panel.showAll ? shown : shown.slice(0, 5)}
          totalIssues={shown.length}
          validationUnavailable={false}
          issueDestinations={destinations}
          noteDestinations={() => []}
        />
      )}
    </>
  );
}
