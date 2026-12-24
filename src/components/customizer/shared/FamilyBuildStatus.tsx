/**
 * Build Status trigger and panel for the aerospace, Battle Armor, infantry and
 * ProtoMech editors. It lists the family's rule results and offers each
 * correction as a button that opens the tab and focuses the control.
 */

import React, { useMemo } from 'react';

import { BuildStatusChip } from './BuildStatusChip';
import { getBuildStatusSummary } from './buildStatusSummary';
import {
  familyFieldDestinationLabel,
  toFamilyValidationIssue,
  type IFamilyBuildField,
  type IFamilyBuildIssue,
} from './familyBuildGuidance';
import { useBuildStatusPanel } from './useBuildStatusPanel';
import { usePhoneSaveDetails } from './usePhoneSaveDetails';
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
}

export function FamilyBuildStatus({
  familyLabel,
  unitName,
  issues,
  onNavigate,
}: IFamilyBuildStatusProps): React.ReactElement {
  const panel = useBuildStatusPanel();
  const saveDetails = usePhoneSaveDetails();
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const summary = getBuildStatusSummary(
    {
      errorCount,
      warningCount: issues.length - errorCount,
      infoCount: 0,
    },
    [],
  );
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
  return (
    <>
      <BuildStatusChip
        summary={summary}
        aria-label={`Review ${familyLabel} checks, ${summary.headline}`}
        title={issues[0]?.message}
        data-family-checks
        ref={panel.trigger}
        aria-expanded={panel.open}
        aria-controls={panel.open ? panel.panelProps.id : undefined}
        onClick={panel.toggle}
      />
      {panel.open && (
        <ValidationSummaryPanel
          {...panel.panelProps}
          summary={summary}
          unitName={unitName}
          notes={[]}
          shown={panel.showAll ? shown : shown.slice(0, 5)}
          totalIssues={shown.length}
          validationUnavailable={false}
          issueDestinations={destinations}
          noteDestinations={() => []}
          details={saveDetails}
        />
      )}
    </>
  );
}
