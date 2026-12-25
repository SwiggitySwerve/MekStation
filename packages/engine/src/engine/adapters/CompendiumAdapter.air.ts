/**
 * What air, its temperature included, a design would die in, and why (MegaMek 48fcb2f64
 * EnvironmentalSealingRules.java, `whyCannotOperateInVacuum`, and
 * PlanetaryConditions.java:664-693). BattleMechs, ProtoMechs, battle armor and
 * aerospace fighters are built sealed. Vehicles need the sealing in vacuum and
 * toxic air, IndustrialMechs only in vacuum, where both also need an engine
 * that does not breathe. Platoons need a suit rated for bad air and the
 * training to live in it, and in extreme heat or cold a kit made for it, a
 * sealed suit or a ride (ConvInfantry.java:1209-1227); none fights in vacuum here, although MegaMek lets
 * those in space suits (docs/OPEN-WORK.md).
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAirDoom } from '@/types/unit/CombatUnitFamily';

import { recordField, stringField } from './CompendiumAdapter.fields';
import {
  isInfantryDefinition,
  platoonSurvivesAir,
  platoonTemperatures,
} from './CompendiumAdapter.smallUnits';
import { isVehicleDefinition } from './CompendiumAdapter.vehicle';

const NOT_SEALED = 'it has no environmental sealing';

export function airDoom(fullUnit: IFullUnit): IAirDoom {
  if (isInfantryDefinition(fullUnit)) return platoonDoom(fullUnit);
  const vacuum = vacuumDoom(fullUnit);
  return {
    ...(vacuum && { vacuumDoom: vacuum }),
    ...(isVehicleDefinition(fullUnit) &&
      !isSealed(fullUnit) && {
        taintDoom: { from: 'toxic', why: NOT_SEALED } as const,
      }),
  };
}

function platoonDoom(fullUnit: IFullUnit): IAirDoom {
  const survives = platoonSurvivesAir(fullUnit);
  const withstands = platoonTemperatures(fullUnit);
  return {
    vacuumDoom: 'its troops have no space suits',
    ...(survives !== 'toxic' && {
      taintDoom: {
        from: survives ? 'toxic' : 'tainted',
        why: 'its troops have no suits and training for it',
      } as const,
    }),
    ...(withstands !== 'both' && {
      temperatureDoom: {
        ...(withstands !== 'heat' && { heat: true }),
        ...(withstands !== 'cold' && { cold: true }),
        why: 'its troops have no protective gear for it',
      } as const,
    }),
  };
}

/** Sealing is listed as equipment on a vehicle and in a 'Mech's slots. */
function isSealed(fullUnit: IFullUnit): boolean {
  const unit = fullUnit as Record<string, unknown>;
  return (
    /submarine/i.test(stringField(unit, 'motionType', 'movementType') ?? '') ||
    /environmental[- ]?seal/i.test(
      JSON.stringify([unit.equipment, unit.criticalSlots]),
    )
  );
}

/** The reason, or undefined for a unit that survives. */
function vacuumDoom(fullUnit: IFullUnit): string | undefined {
  const unit = fullUnit as Record<string, unknown>;
  if (/conventional fighter/i.test(fullUnit.unitType))
    return 'its engine needs air';

  const vehicle = isVehicleDefinition(fullUnit);
  const motion = stringField(unit, 'motionType', 'movementType') ?? '';
  if (vehicle && /hover|vtol|wige/i.test(motion))
    return 'it has nothing to push against';
  const industrial = /industrial/i.test(
    stringField(recordField(unit.structure), 'type') ?? '',
  );
  if ((vehicle || industrial) && !isSealed(fullUnit)) return NOT_SEALED;
  const engine = stringField(recordField(unit.engine), 'type') ?? '';
  return /^(ice|steam|none)$|combustion/i.test(engine)
    ? 'its engine needs air'
    : undefined;
}
