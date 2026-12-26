/**
 * What air, its temperature included, a design would die in, and why (MegaMek 48fcb2f64
 * EnvironmentalSealingRules.java, `whyCannotOperateInVacuum`, and
 * PlanetaryConditions.java:664-693). BattleMechs, ProtoMechs, battle armor and
 * aerospace fighters are built sealed. Vehicles need the sealing in vacuum and
 * toxic air, IndustrialMechs only in vacuum, where both also need an engine
 * that does not breathe. Platoons need a suit rated for bad air and the
 * training to live in it, in vacuum a space suit and no rotors
 * (ConvInfantry.java:1204), and in extreme heat or cold a kit made for it, a
 * sealed suit or a ride (ConvInfantry.java:1209-1227).
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitGameState } from '@/types/gameplay';
import type { IAirDoom } from '@/types/unit/CombatUnitFamily';

import { recordField, stringField } from './CompendiumAdapter.fields';
import { squadLoad } from './CompendiumAdapter.movementInfantry';
import {
  isBattleArmorDefinition,
  isInfantryDefinition,
  platoonSurvivesAir,
  platoonTemperatures,
  platoonWithoutAir,
} from './CompendiumAdapter.smallUnits';
import { isVehicleDefinition } from './CompendiumAdapter.vehicle';
import { engineNeedsAir, isSealed } from './CompendiumAdapter.waterGear';

const NOT_SEALED = 'it has no environmental sealing';
const NO_LIFT = 'it has nothing to push against';

export function airDoom(fullUnit: IFullUnit): IAirDoom {
  if (isInfantryDefinition(fullUnit)) return platoonDoom(fullUnit);
  const vacuum = vacuumDoom(fullUnit);
  return {
    ...(vacuum && { vacuumDoom: vacuum }),
    ...(isVehicleDefinition(fullUnit) &&
      !isAirtight(fullUnit) && {
        taintDoom: { from: 'toxic', why: NOT_SEALED } as const,
      }),
  };
}

/**
 * Clan suits close their own holes, unless an exoskeleton gave that up
 * (BattleArmor.java:1864-1870). No catalog squad mounts a HarJel system. A
 * vehicle without sealing lets the air in slowly.
 */
export function airSeal(fullUnit: IFullUnit): Pick<IUnitGameState, 'airSeal'> {
  const unit = fullUnit as Record<string, unknown>;
  if (isVehicleDefinition(fullUnit))
    return isAirtight(fullUnit) ? {} : { airSeal: 'none' };
  return isBattleArmorDefinition(fullUnit) &&
    squadLoad(unit).clan &&
    !(unit.isExoskeleton === true && unit.clanExoWithoutHarJel === true)
    ? { airSeal: 'harjel' }
    : {};
}

function platoonDoom(fullUnit: IFullUnit): IAirDoom {
  const survives = platoonSurvivesAir(fullUnit);
  const withstands = platoonTemperatures(fullUnit);
  const { sealedSuits, flies } = platoonWithoutAir(fullUnit);
  const vacuum = flies
    ? NO_LIFT
    : sealedSuits
      ? undefined
      : 'its troops have no space suits';
  return {
    ...(vacuum && { vacuumDoom: vacuum }),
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

/** A submarine is built sealed; other designs mount the gear for it. */
function isAirtight(fullUnit: IFullUnit): boolean {
  const unit = fullUnit as Record<string, unknown>;
  return (
    /submarine/i.test(stringField(unit, 'motionType', 'movementType') ?? '') ||
    isSealed(unit)
  );
}

/** The reason, or undefined for a unit that survives. */
function vacuumDoom(fullUnit: IFullUnit): string | undefined {
  const unit = fullUnit as Record<string, unknown>;
  if (/conventional fighter/i.test(fullUnit.unitType))
    return 'its engine needs air';

  const vehicle = isVehicleDefinition(fullUnit);
  const motion = stringField(unit, 'motionType', 'movementType') ?? '';
  if (vehicle && /hover|vtol|wige/i.test(motion)) return NO_LIFT;
  const industrial = /industrial/i.test(
    stringField(recordField(unit.structure), 'type') ?? '',
  );
  if ((vehicle || industrial) && !isAirtight(fullUnit)) return NOT_SEALED;
  return engineNeedsAir(unit) ? 'its engine needs air' : undefined;
}
