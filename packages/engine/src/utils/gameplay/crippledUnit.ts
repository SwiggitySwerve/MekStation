/**
 * Whether a unit is crippled. The Cripple victory condition and Forced
 * Withdrawal both read this one rule.
 *
 * It follows MegaMek 48fcb2f64 `isCrippled` per family: Mek.java:6861-6961,
 * Tank.java:2885-2925, Aero.java:2553-2595, ProtoMek.java:1279-1297,
 * ConvInfantry.java:2158-2168 and BattleArmor.java:1436-1446.
 *
 * Two parts of MegaMek's rule need facts a battle's state does not record, so
 * a unit crippled only by them does not count here:
 * - weapons: MegaMek also counts a unit whose working weapons are out of ammo,
 *   or deal under 5 damage and reach under 6 hexes (Entity.java:1241-1262);
 * - aerospace: fuel tank, fire control and CIC hits.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { CockpitType } from '@/types/construction/CockpitType';
import { VehicleLocation } from '@/types/construction/UnitLocation';

import { getLiveWeaponLegality } from './attackLegality';
import { destroyedSensorSlots } from './sensorDamage';

const CRIPPLING_CREW_HITS = 4;
const LIMBS = ['left_arm', 'right_arm', 'left_leg', 'right_leg'];
const SIDE_TORSOS = ['left_torso', 'right_torso'];

type CombatStateOf<K extends string> = Extract<
  NonNullable<IUnitGameState['combatState']>,
  { readonly kind: K }
>['state'];

function isLocationLost(unit: IUnitGameState, location: string): boolean {
  return (
    unit.destroyedLocations.includes(location) ||
    (unit.startingInternalStructure?.[location] !== undefined &&
      (unit.structure[location] ?? 0) <= 0)
  );
}

function hasInternalDamage(unit: IUnitGameState, location: string): boolean {
  const starting = unit.startingInternalStructure?.[location];
  return (
    isLocationLost(unit, location) ||
    (starting !== undefined && (unit.structure[location] ?? 0) < starting)
  );
}

/** False when the state lists no weapons: unknown is not the same as lost. */
function hasLostEveryWeapon(unit: IUnitGameState): boolean {
  const weapons = Object.entries(unit.weaponLocationById ?? {}).map(
    ([id, location]) => ({ id, location }),
  );
  return (
    weapons.length > 0 &&
    weapons.every(
      (weapon) =>
        !getLiveWeaponLegality(weapon, unit, { roster: weapons }).legal,
    )
  );
}

function sensorsAreGone(unit: IUnitGameState): boolean {
  const headHits = unit.criticalSlotManifest
    ? destroyedSensorSlots(unit, 'head')
    : (unit.componentDamage?.sensorHits ?? 0);
  return (
    headHits > 1 &&
    (unit.cockpitType !== CockpitType.TORSO_MOUNTED ||
      destroyedSensorSlots(unit, 'center_torso') > 0)
  );
}

function isMechCrippled(unit: IUnitGameState): boolean {
  const engineHits = unit.componentDamage?.engineHits ?? 0;
  const gyroHits = unit.componentDamage?.gyroHits ?? 0;
  const openTorsos = [...SIDE_TORSOS, 'center_torso'].filter(
    (torso) => hasInternalDamage(unit, torso) && (unit.armor[torso] ?? 0) < 1,
  );
  return (
    LIMBS.filter((limb) => hasInternalDamage(unit, limb)).length >= 3 ||
    openTorsos.length >= 2 ||
    SIDE_TORSOS.some((torso) => isLocationLost(unit, torso)) ||
    engineHits >= 2 ||
    (engineHits >= 1 && gyroHits >= 1) ||
    sensorsAreGone(unit) ||
    unit.pilotWounds >= CRIPPLING_CREW_HITS ||
    hasLostEveryWeapon(unit)
  );
}

const VEHICLE_ARMORED_LOCATIONS = [
  VehicleLocation.FRONT,
  VehicleLocation.LEFT,
  VehicleLocation.RIGHT,
  VehicleLocation.REAR,
  VehicleLocation.TURRET,
  VehicleLocation.TURRET_2,
];

/**
 * A location with structure and no armor left. The state does not hold the
 * starting armor, so a vehicle built with a bare location reads as crippled
 * from the start; the victory condition leaves such units out.
 */
function isVehicleCrippled(
  unit: IUnitGameState,
  state: CombatStateOf<'vehicle'>,
): boolean {
  const armor: Readonly<Record<string, number | undefined>> = state.armor;
  const structure: typeof armor = state.structure;
  return (
    VEHICLE_ARMORED_LOCATIONS.some(
      (location) =>
        state.destroyedLocations.includes(location) ||
        ((structure[location] ?? 0) > 0 && (armor[location] ?? 0) < 1),
    ) || hasLostEveryWeapon(unit)
  );
}

function isAerospaceCrippled(
  unit: IUnitGameState,
  state: CombatStateOf<'aero'>,
): boolean {
  return (
    state.currentSI < state.maxSI * 0.5 ||
    (unit.componentDamage?.engineHits ?? 0) > 0 ||
    unit.pilotWounds >= CRIPPLING_CREW_HITS ||
    hasLostEveryWeapon(unit)
  );
}

function isSquadCrippled({
  troopers,
  squadSize,
}: CombatStateOf<'squad'>): boolean {
  return troopers.filter(({ alive }) => alive).length < squadSize * 0.5;
}

export function isUnitCrippled(unit: IUnitGameState): boolean {
  const combat = unit.combatState;
  switch (combat?.kind) {
    case 'vehicle':
      return isVehicleCrippled(unit, combat.state);
    case 'aero':
      return isAerospaceCrippled(unit, combat.state);
    case 'proto':
      return (
        unit.pilotWounds >= CRIPPLING_CREW_HITS || hasLostEveryWeapon(unit)
      );
    case 'platoon':
      return (
        combat.state.survivingTroopers < combat.state.startingTroopers * 0.25
      );
    case 'squad':
      return isSquadCrippled(combat.state);
    default:
      return isMechCrippled(unit);
  }
}
