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
  // Sealing is listed as equipment on a vehicle and in a 'Mech's slots.
  const mounted = JSON.stringify([unit.equipment, unit.criticalSlots]);
  if (
    (vehicle || industrial) &&
    !/submarine/i.test(motion) &&
    !/environmental[- ]?seal/i.test(mounted)
  )
    return 'it has no environmental sealing';
  const engine = stringField(recordField(unit.engine), 'type') ?? '';
  return /^(ice|steam|none)$|combustion/i.test(engine)
    ? 'its engine needs air'
    : undefined;
}
