import React from 'react';

import { useInfantryStore } from '@/stores/useInfantryStore';
import { computeInfantryStateCarryingWeight } from '@/unit-editor/infantryState';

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
import { InfantryPlatoonCounter } from './InfantryPlatoonCounter';
import { InfantryProtectionSection } from './InfantryProtectionSection';
import { InfantryStatusBar } from './InfantryStatusBar';

interface InfantryBuildTabProps {
  readOnly?: boolean;
  platoonOnly?: boolean;
}

export function InfantryBuildTab({
  readOnly = false,
  platoonOnly = false,
}: InfantryBuildTabProps): React.ReactElement {
  const state = useInfantryStore((s) => s);
  const carryingWeight = computeInfantryStateCarryingWeight(state);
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
      <InfantryStatusBar
        platoonStrength={platoonControls.platoonStrength}
        groundMP={platoonControls.groundMP}
        jumpMP={platoonControls.jumpMP}
        fieldGuns={state.fieldGuns}
        armorKit={protectionControls.armorKit}
        carryingWeight={carryingWeight}
      />
      <InfantryPlatoonCounter />
    </div>
  );
}

export default InfantryBuildTab;
