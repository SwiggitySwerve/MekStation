import React from 'react';

import { InfantryQuirksCard } from '../quirks/SmallUnitQuirksCards';
import { useInfantryPlatoonControls } from './InfantryBuildTab.logic';
import { InfantryPlatoonConfigurationSection } from './InfantryBuildTab.sections';
import { InfantryPlatoonCounter } from './InfantryPlatoonCounter';

/** Platoon tab: squad configuration, trooper counter and unit quirks. */
export function InfantryPlatoonTab({
  readOnly = false,
}: {
  readOnly?: boolean;
}): React.ReactElement {
  const platoonControls = useInfantryPlatoonControls(readOnly);
  return (
    <div className="space-y-6">
      <InfantryPlatoonConfigurationSection
        readOnly={readOnly}
        controls={platoonControls}
      />
      <InfantryPlatoonCounter />
      <InfantryQuirksCard readOnly={readOnly} />
    </div>
  );
}
