import React from 'react';

import { InfantryQuirksCard } from '../quirks/SmallUnitQuirksCards';
import {
  useInfantryPlatoonControls,
  useInfantryProtectionControls,
} from './InfantryBuildTab.logic';
import {
  InfantryPlatoonConfigurationSection,
  InfantryWeaponsSection,
} from './InfantryBuildTab.sections';
import { InfantryFieldGunsSection } from './InfantryFieldGunsSection';
import { InfantryPlatoonCounter } from './InfantryPlatoonCounter';
import { InfantryProtectionSection } from './InfantryProtectionSection';

interface InfantryBuildTabProps {
  readOnly?: boolean;
  platoonOnly?: boolean;
}

export function InfantryBuildTab({
  readOnly = false,
  platoonOnly = false,
}: InfantryBuildTabProps): React.ReactElement {
  const platoonControls = useInfantryPlatoonControls(readOnly);
  const protectionControls = useInfantryProtectionControls(
    platoonControls.infantryMotive,
  );
  return (
    <div className="space-y-6">
      <InfantryPlatoonConfigurationSection
        readOnly={readOnly}
        controls={platoonControls}
      />
      <InfantryPlatoonCounter />
      {!platoonOnly && (
        <>
          <InfantryWeaponsSection readOnly={readOnly} />
          <InfantryProtectionSection
            readOnly={readOnly}
            {...protectionControls}
          />
          <InfantryFieldGunsSection readOnly={readOnly} />
        </>
      )}
      <InfantryQuirksCard readOnly={readOnly} />
    </div>
  );
}

export default InfantryBuildTab;
