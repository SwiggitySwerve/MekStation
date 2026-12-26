import type {
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { BASE_HEAT_SINKS } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import {
  structureForConstruction,
  sumLocationValues,
} from '@/types/gameplay/CombatLocationHelpers';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import {
  ammoFromWeapons,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { isAMSMount } from '@/utils/gameplay/amsEligibility';
import { canFlipArms } from '@/utils/gameplay/armFlip';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { applyLiveWeaponLegalityToWeapons } from '@/utils/gameplay/attackLegality';
import { chainWhipPartnerId } from '@/utils/gameplay/chainWhipHold';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import {
  iNarcHaywireModifier,
  iNarcLoadedStatus,
  isTagDesignatorWeapon,
} from '@/utils/gameplay/designatorMarkers';
import { mountTurns } from '@/utils/gameplay/directionalTorsoMounts';
import { applyDestroyedArtemisFcsToWeapons } from '@/utils/gameplay/fireControlLoss';
import {
  blueShieldActive,
  holdsCharge,
  ppcHitDamage,
} from '@/utils/gameplay/gameState/switchedEquipmentState';
import { standingHeat, workingHeatSinkCapacity } from '@/utils/gameplay/heat';
import { lostLocations } from '@/utils/gameplay/legDamage';
import { workingMachineGunArray } from '@/utils/gameplay/machineGunArrays';
import {
  iNarcHomingTeams,
  narcPodTeams,
} from '@/utils/gameplay/missileGuidance';
import { pilotMovementFacts } from '@/utils/gameplay/movement/costContext';
import { standUpHeatCost } from '@/utils/gameplay/movement/declaredHeat';
import { mpSpentBeforeFall } from '@/utils/gameplay/movement/movingOnAfterFall';
import { planRunningWithDamagePSR } from '@/utils/gameplay/movement/runningDamagePsr';
import { nativeDamageTargetBlockedReason } from '@/utils/gameplay/nativeDamageTarget';
import { combatComputerCooling } from '@/utils/gameplay/quirkModifiers';
import { isLit } from '@/utils/gameplay/searchlights';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { canBurn } from '@/utils/gameplay/unitsInFire';
import { frontTurretFacingOf } from '@/utils/gameplay/vehicleFiringArc';
import { turretMayTurn } from '@/utils/gameplay/vehicleTurretLifecycle';
import {
  applyLiveVehicleMountArcsToWeapons,
  effectiveWeaponLocation,
} from '@/utils/gameplay/weaponMountArcProfile';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
  onlyMainGunTurns,
  torsoTwistRange,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IAIUnitState, IWeapon } from './types';

function applyUnitWeaponLocationsToWeapons(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  const locationById = unit.weaponLocationById;
  if (!locationById) {
    return weapons;
  }

  let changed = false;
  const projected = weapons.map((weapon) => {
    if (weapon.location !== undefined) {
      return weapon;
    }
    const mappedLocation = effectiveWeaponLocation(unit, weapon);
    if (mappedLocation === undefined) {
      return weapon;
    }
    changed = true;
    return { ...weapon, location: mappedLocation };
  });
  return changed ? projected : weapons;
}

/**
 * Heat the working sinks remove each turn, less what engine damage and stealth
 * armor add. Below zero the unit heats up even when it holds its fire.
 */
export function heatDissipationForAI(
  unit: IUnitGameState,
  heatGained = standingHeat(unit),
): number {
  return (
    workingHeatSinkCapacity(
      unit.heatSinks ?? BASE_HEAT_SINKS,
      unit.heatSinkType,
      unit.componentDamage?.heatSinksDestroyed,
    ) -
    heatGained +
    combatComputerCooling(unit, Infinity)
  );
}

/** The armor and structure each unit had when the battle opened. */
export type RosterOpening = ReadonlyMap<
  string,
  Required<Pick<IGameUnit, 'armorByLocation' | 'structureByLocation'>>
>;

/** The opening of a battle's roster, without the units that record none. */
export function openingOf(
  roster: readonly Pick<
    IGameUnit,
    'id' | 'armorByLocation' | 'structureByLocation'
  >[],
): RosterOpening {
  return new Map(
    roster.flatMap(({ id, armorByLocation, structureByLocation }) =>
      armorByLocation && structureByLocation
        ? [[id, { armorByLocation, structureByLocation }] as const]
        : [],
    ),
  );
}

/** How much of what it entered the battle with is left of a unit. */
function conditionOf(
  { armor, structure }: IUnitGameState,
  {
    armorByLocation,
    structureByLocation,
  }: NonNullable<ReturnType<RosterOpening['get']>>,
): Pick<IAIUnitState, 'remainingHpFraction' | 'structureState'> {
  const internalByLocation = structureForConstruction(
    structure,
    structureByLocation,
  );
  const full =
    sumLocationValues(armorByLocation) + sumLocationValues(structureByLocation);
  return {
    structureState: {
      armorByLocation: armor,
      armorMaxByLocation: armorByLocation,
      internalByLocation,
      internalMaxByLocation: structureByLocation,
    },
    ...(full > 0 && {
      remainingHpFraction:
        (sumLocationValues(armor) + sumLocationValues(internalByLocation)) /
        full,
    }),
  };
}

/**
 * Project the represented state for bot decisions. Callers choose their own
 * skill and legacy ammunition defaults. Never invent equipment here.
 * See MegaMek 48fcb2f64 Mek.java:2499-2504,2533-2535,2657-2667
 * and Tank.java:1306-1308 for the facing rules delegated below.
 */
export function projectAIUnit(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
  gunnery: number,
  fallbackAmmo: IAIUnitState['ammo'],
  opening?: RosterOpening,
): IAIUnitState {
  const entered = opening?.get(unit.id);
  const locatedWeapons = applyUnitWeaponLocationsToWeapons(unit, weapons);
  const supportsTorsoTwist = attackerSupportsTorsoTwist(
    attackerArcContextFromUnitState(unit.id, unit),
  );
  const torsoTwist = supportsTorsoTwist ? unit.torsoTwist : undefined;
  const vehicle = unit.combatState?.kind === 'vehicle';
  // A turret turns to any facing, so three hexsides each way reaches them all.
  const twistRange = vehicle
    ? turretMayTurn(unit, 'main')
      ? 3
      : 0
    : supportsTorsoTwist && !unit.isBracing
      ? torsoTwistRange(unit)
      : 0;
  const { animalMimicGait, environmentalSpecialty, vehicleTerrain } =
    pilotMovementFacts(unit);
  const attackerState = buildWeaponAttackAttackerToHitState(unit, gunnery);
  const targetState = buildWeaponAttackTargetToHitState(unit, false);
  const projectedAirborne = targetState.isAirborne ?? unit.isAirborne;
  const haywire = iNarcHaywireModifier(unit);
  const liveWeapons = applyLiveWeaponLegalityToWeapons(unit, locatedWeapons);
  const tagWeapons = applyLiveVehicleMountArcsToWeapons(
    unit,
    liveWeapons.filter(isTagDesignatorWeapon),
  );
  const turns = mountTurns(unit);

  const gripPartner = chainWhipPartnerId(unit);
  return {
    unitId: unit.id,
    ...(entered && conditionOf(unit, entered)),
    ...(gripPartner !== undefined && { chainWhipPartnerId: gripPartner }),
    ...(nativeDamageTargetBlockedReason(unit) && {
      nativeDamageUnavailable: true,
    }),
    position: unit.position,
    facing: unit.facing,
    ...(unit.secondaryFacing !== undefined && (supportsTorsoTwist || vehicle)
      ? { secondaryFacing: unit.secondaryFacing }
      : {}),
    ...(unit.mountFacings ? { mountFacings: unit.mountFacings } : {}),
    ...(turns.length > 0 ? { mountTurns: turns } : {}),
    ...(unit.armsFlipped ? { armsFlipped: true } : {}),
    ...(canFlipArms(unit) ? { armsMayFlip: true } : {}),
    ...(frontTurretFacingOf(unit) !== undefined
      ? {
          frontTurretFacing: frontTurretFacingOf(unit),
          frontTurretMayTurn: turretMayTurn(unit, 'front'),
        }
      : {}),
    ...(torsoTwist !== undefined ? { torsoTwist } : {}),
    ...(twistRange > 0 ? { torsoTwistRange: twistRange } : {}),
    heat: unit.heat,
    ...(unit.iNarcPods?.length
      ? { iNarcHomingTeams: iNarcHomingTeams(unit) }
      : {}),
    ...(unit.iNarcPods?.length || unit.narcedBy?.length
      ? { narcPodTeams: narcPodTeams(unit) }
      : {}),
    ...(blueShieldActive(unit) ? { blueShieldActive: true } : {}),
    ...(haywire && { iNarcHaywire: haywire }),
    ...(unit.tagDesignated && { tagDesignated: true }),
    side: unit.side,
    ammoState: usableAmmo(unit),
    heatDissipation: heatDissipationForAI(unit),
    weapons: applyLiveVehicleMountArcsToWeapons(
      unit,
      applyDestroyedArtemisFcsToWeapons(
        unit,
        liveWeapons
          // An anti-missile system only shoots down missiles.
          .filter((weapon) => !isAMSMount(weapon.id, weapon.name))
          // Artillery fires at hexes: `artilleryOrders.ts`.
          .filter((weapon) => !artilleryWeapon(weapon.id, weapon.name))
          // It does no damage: `tagWeapons`.
          .filter((weapon) => !isTagDesignatorWeapon(weapon))
          .map((weapon) => workingMachineGunArray(weapon, locatedWeapons, unit))
          .map((weapon) => iNarcLoadedStatus(weapon, usableAmmo(unit)))
          .map((weapon) =>
            holdsCharge(unit.ppcCapacitors?.[weapon.id])
              ? {
                  ...weapon,
                  damage: ppcHitDamage(weapon.damage, weapon.name, true),
                }
              : weapon,
          ),
      ),
    ),
    ...(tagWeapons.length && { tagWeapons }),
    ammo:
      unit.ammoState && Object.keys(unit.ammoState).length > 0
        ? ammoFromWeapons(
            locatedWeapons,
            usableAmmo(unit) ?? {},
            selectedAmmoWeaponType,
            unit,
          )
        : fallbackAmmo,
    destroyed: !getUnitOperability(unit).onField,
    gunnery,
    movementType: unit.movementThisTurn,
    hexesMoved: unit.hexesMovedThisTurn,
    prone: unit.prone ?? false,
    ...(mpSpentBeforeFall(unit) > 0 && { mpSpent: mpSpentBeforeFall(unit) }),
    ...(unit.hullDown === true ? { hullDown: true } : {}),
    ...(unit.isTripod === true ? { isTripod: true } : {}),
    ...(lostLocations(unit).length > 0
      ? { destroyedLocations: [...lostLocations(unit)] }
      : {}),
    unitType: unit.unitType,
    ...(canBurn(unit) ? { canBurn: true as const } : {}),
    ...(unit.combatState?.kind !== undefined
      ? {
          combatStateKind: unit.combatState.kind,
          ...(onlyMainGunTurns(unit) && { onlyMainGunTurns: true }),
        }
      : {}),
    ...(unit.combatState?.kind === 'aero'
      ? { combatState: unit.combatState }
      : {}),
    ...(!tracksHeat(unit) && { tracksHeat: false }),
    ...(standUpHeatCost(unit) === 0 && { heatPerStand: 0 }),
    ...(planRunningWithDamagePSR({
      unitId: unit.id,
      unit,
      movementType: MovementType.Run,
      steps: [{ kind: 'forward', index: 0 }],
    }) && { rollsWhenRunning: true }),
    ...(projectedAirborne !== undefined
      ? { isAirborne: projectedAirborne }
      : {}),
    ...(unit.isEvading === true ? { isEvading: true } : {}),
    abilities: unit.abilities,
    ...(animalMimicGait && { animalMimicGait }),
    ...(environmentalSpecialty && { environmentalSpecialty }),
    ...(vehicleTerrain && { vehicleTerrain }),
    estimatedShotContext: {
      attackerState,
      targetState,
      unit,
      terrainUnit: {
        combatState: unit.combatState,
        pilotSpas: unit.pilotSpas,
        isIlluminated: isLit(unit) || undefined,
        destroyed: unit.destroyed,
        tonnage: unit.tonnage,
        motionType: unit.motionType,
        unitHeight: unit.unitHeight,
        conversionMode: unit.conversionMode,
        lamAirMekAltitude: unit.lamAirMekAltitude,
        unitQuirks: unit.unitQuirks,
        hullDown: unit.hullDown,
      },
    },
  };
}
