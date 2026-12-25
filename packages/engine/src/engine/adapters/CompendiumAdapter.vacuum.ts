/**
 * Why a unit would die in vacuum or trace air (MegaMek 48fcb2f64
 * EnvironmentalSealingRules.java, `whyCannotOperateInVacuum`). BattleMechs,
 * ProtoMechs, battle armor and aerospace fighters are built sealed;
 * IndustrialMechs and vehicles need the sealing, and an engine that does not
 * breathe.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { recordField, stringField } from './CompendiumAdapter.fields';
import { isInfantryDefinition } from './CompendiumAdapter.smallUnits';
import { isVehicleDefinition } from './CompendiumAdapter.vehicle';
import { engineNeedsAir, isSealed } from './CompendiumAdapter.waterGear';

/** The reason, or undefined for a unit that survives. */
export function vacuumDoom(fullUnit: IFullUnit): string | undefined {
  const unit = fullUnit as Record<string, unknown>;
  if (isInfantryDefinition(fullUnit)) return 'its troops have no space suits';
  if (/conventional fighter/i.test(fullUnit.unitType))
    return 'its engine needs air';

  const vehicle = isVehicleDefinition(fullUnit);
  const motion = stringField(unit, 'motionType', 'movementType') ?? '';
  if (vehicle && /hover|vtol|wige/i.test(motion))
    return 'it has nothing to push against';
  const industrial = /industrial/i.test(
    stringField(recordField(unit.structure), 'type') ?? '',
  );
  if ((vehicle || industrial) && !/submarine/i.test(motion) && !isSealed(unit))
    return 'it has no environmental sealing';
  return engineNeedsAir(unit) ? 'its engine needs air' : undefined;
}
