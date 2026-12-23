/**
 * Keep the five personnel statistics together. The checks button shares the
 * section row, including when the phone picker replaces the full tab list.
 * @spec openspec/specs/customizer-responsive-layout/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-info-banner/spec.md
 */
import React from 'react';

import {
  focusFamilyBuildField,
  type IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';
import { FamilyBuildStatus } from '../shared/FamilyBuildStatus';
import { CustomizerTabs } from './CustomizerTabs';

interface IPersonnelTabsProps extends React.ComponentProps<
  typeof CustomizerTabs
> {
  readonly familyLabel: 'Battle Armor' | 'infantry';
  readonly unitName: string;
  readonly issues: readonly IFamilyBuildIssue[];
}

export function PersonnelTabs({
  familyLabel,
  unitName,
  issues,
  ...tabs
}: IPersonnelTabsProps): React.ReactElement {
  return (
    <div className="bg-surface-base flex min-w-0 shrink-0 items-center gap-1">
      <CustomizerTabs {...tabs} className="min-w-0 flex-1" />
      <FamilyBuildStatus
        compact
        className="border-border-theme-subtle min-h-[44px] min-w-[44px] shrink-0 border px-2! text-xs"
        familyLabel={familyLabel}
        unitName={unitName}
        issues={issues}
        onNavigate={(field) => {
          tabs.onTabChange(field.tabId);
          focusFamilyBuildField(field);
        }}
      />
    </div>
  );
}
