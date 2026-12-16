/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { InfantryWeaponsSection } from './InfantryBuildTab.sections';

export interface InfantrySecondaryWeaponsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function InfantrySecondaryWeaponsTab({
  readOnly = false,
  className = '',
}: InfantrySecondaryWeaponsTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="infantry-secondary-weapons-tab">
      <InfantryWeaponsSection readOnly={readOnly} focus="secondary" />
    </div>
  );
}

export default InfantrySecondaryWeaponsTab;
