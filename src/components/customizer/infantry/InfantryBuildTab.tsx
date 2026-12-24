import React from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';

import { UnitIdentityCard } from '../shared/EditorParts';
import {
  useInfantryPlatoonControls,
  useInfantryProtectionControls,
} from './InfantryBuildTab.logic';
import {
  InfantryPlatoonConfigurationSection,
  InfantryWeaponsSection,
} from './InfantryBuildTab.sections';
import { InfantryFieldGunsSection } from './InfantryFieldGunsSection';
import { InfantryProtectionSection } from './InfantryProtectionSection';

interface InfantryBuildTabProps {
  readOnly?: boolean;
  platoonOnly?: boolean;
}

export function InfantryBuildTab({
  readOnly = false,
  platoonOnly = false,
}: InfantryBuildTabProps): React.ReactElement {
  const state = useInfantryStore((s) => s);
  const platoonControls = useInfantryPlatoonControls(readOnly);
  const protectionControls = useInfantryProtectionControls(
    platoonControls.infantryMotive,
  );
  return (
    <div className="space-y-6">
      <UnitIdentityCard
        chassis={state.chassis}
        model={state.model}
        techBase={state.techBase}
        readOnly={readOnly}
        onChassisChange={state.setChassis}
        onModelChange={state.setModel}
        onTechBaseChange={state.setTechBase}
      />
      <InfantryPlatoonConfigurationSection
        readOnly={readOnly}
        controls={platoonControls}
      />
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
    </div>
  );
}

export default InfantryBuildTab;
