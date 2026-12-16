/**
 * Infantry Build Tab Component
 *
 * Configuration of infantry platoon settings, weapons, armor, and field guns.
 * Binds to InfantryMotive, IPlatoonComposition, weapon table, and field gun catalog.
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */

import React from 'react';

import { computeInfantryStateCarryingWeight } from '@/stores/infantryState';
import { useInfantryStore } from '@/stores/useInfantryStore';

import {
  useInfantryFieldGunControls,
  useInfantryIdentityControls,
  useInfantryPlatoonControls,
  useInfantryProtectionControls,
} from './InfantryBuildTab.logic';
import {
  InfantryIdentitySection,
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
  const identityControls = useInfantryIdentityControls(readOnly);
  const platoonControls = useInfantryPlatoonControls(readOnly);
  const protectionControls = useInfantryProtectionControls(
    platoonControls.infantryMotive,
  );
  const fieldGunControls = useInfantryFieldGunControls(
    readOnly,
    platoonControls.infantryMotive,
  );

  return (
    <div className="space-y-6">
      <InfantryIdentitySection
        readOnly={readOnly}
        controls={identityControls}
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
          <InfantryFieldGunsSection
            readOnly={readOnly}
            canUseFieldGuns={fieldGunControls.canUseFieldGuns}
            fieldGuns={fieldGunControls.fieldGuns}
            addedFieldGunIds={fieldGunControls.addedFieldGunIds}
            catalog={fieldGunControls.catalog}
            onAddFieldGun={fieldGunControls.handleAddFieldGun}
            onRemoveFieldGun={fieldGunControls.handleRemoveFieldGun}
            onFieldGunAmmo={fieldGunControls.handleFieldGunAmmo}
          />
        </>
      )}
      <InfantryStatusBar
        platoonStrength={platoonControls.platoonStrength}
        groundMP={platoonControls.groundMP}
        jumpMP={platoonControls.jumpMP}
        fieldGuns={fieldGunControls.fieldGuns}
        armorKit={protectionControls.armorKit}
        carryingWeight={carryingWeight}
      />
      <InfantryPlatoonCounter />
    </div>
  );
}

export default InfantryBuildTab;
