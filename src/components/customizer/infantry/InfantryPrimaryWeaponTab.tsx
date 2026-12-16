/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { InfantryWeaponsSection } from './InfantryBuildTab.sections';

export interface InfantryPrimaryWeaponTabProps {
  readOnly?: boolean;
  className?: string;
}

export function InfantryPrimaryWeaponTab({
  readOnly = false,
  className = '',
}: InfantryPrimaryWeaponTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="infantry-primary-weapon-tab">
      <InfantryWeaponsSection readOnly={readOnly} focus="primary" />
    </div>
  );
}

export default InfantryPrimaryWeaponTab;
