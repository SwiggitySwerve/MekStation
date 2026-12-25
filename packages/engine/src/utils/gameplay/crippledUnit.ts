import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay';
import type { IWeaponFirepower } from '@/types/gameplay/GameSessionUnitTypes';
import type { AerospaceArc } from '@/types/unit/AerospaceArcTypes';

import { CockpitType } from '@/types/construction/CockpitType';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
/**
 * Whether a unit is crippled. The Cripple victory condition and Forced
 * Withdrawal both read this one rule.
 *
 * It follows MegaMek 48fcb2f64 `isCrippled` per family: Mek.java:6861-6961,
 * Tank.java:2885-2925, Aero.java:2553-2595, ProtoMek.java:1279-1297,
 * ConvInfantry.java:2158-2168 and BattleArmor.java:1436-1446.
 *
 * Weapons (Entity.java:1236-1262): a 'Mech, vehicle or aircraft that began
 * with viable weapons is crippled once its working ones are not viable
 * (Mek.java:6914-6924, Tank.java:2912-2922, Aero.java:2584-2590). Viable means
 * 5 damage in total, or one weapon with long range 6. A ProtoMech is crippled
 * once no weapon works (ProtoMek.java:1286-1296). A weapon out of ammunition
 * does not work (Mounted.java:1466-1491). A battle whose opening records no
 * weapon firepower counts only a unit that lost every weapon.
 *
 * One part of MegaMek's rule needs facts a battle's state does not record, so
 * it does not count here: aerospace fuel tank, fire control and CIC hits.
 */
import { entryAt } from '@/utils/indexed';

import { getTotalAmmo, hasBinFor } from './ammoTracking/state';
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

/**
 * A raised shield, a chain whip grip and a charging capacitor all end: the
 * weapons are not lost.
 */
function withoutPassingBlocks(unit: IUnitGameState): IUnitGameState {
  return {
    ...unit,
    shieldModes: undefined,
    isChainWhipGrappled: undefined,
    ppcCapacitors: undefined,
  };
}

const VIABLE_DAMAGE = 5;
const VIABLE_LONG_RANGE = 6;

/**
 * What MegaMek counts a weapon as dealing. An anti-missile system deals damage
 * when fired by hand (ISAMS.java:65, CLAMS.java:67, ISLaserAMS.java:67), and a
 * machine gun array counts as one machine gun beside its guns (ISMGA.java:74).
 * The catalog gives both 0 or the whole array's damage. A missile rack keeps
 * its full salvo, where MegaMek counts one per tube (Compute.java:6806-6813):
 * every rack reaches 6 hexes, so the difference decides nothing.
 */
function countedDamage(weapon: IWeapon): number {
  if (weapon.linkedGunIds) return 2;
  if (/anti-missile/i.test(weapon.name))
    return /laser/i.test(weapon.name) ? 3 : 2;
  return weapon.damage;
}

/**
 * The facts a battle's opening records for this rule. `ammo` lists the weapons
 * that draw on ammunition (`ammoFromWeapons`); `arcOf`, given for an aircraft,
 * also records each gun's name and arc.
 */
export function weaponFirepowerFromWeapons(
  weapons: readonly IWeapon[],
  ammo: Readonly<Record<string, number>>,
  arcOf?: (weapon: IWeapon) => AerospaceArc,
): Readonly<Record<string, IWeaponFirepower>> | undefined {
  if (weapons.length === 0) return undefined;
  return Object.fromEntries(
    weapons.map((weapon) => [
      weapon.id,
      {
        damage: countedDamage(weapon),
        longRange: weapon.longRange,
        ...(ammo[weapon.id] !== undefined && {
          ammoType: weapon.ammoWeaponType ?? weapon.name,
        }),
        ...(arcOf && { name: weapon.name, arc: arcOf(weapon) }),
      },
    ]),
  );
}

function areViable(weapons: readonly IWeaponFirepower[]): boolean {
  return (
    weapons.some((weapon) => weapon.longRange >= VIABLE_LONG_RANGE) ||
    weapons.reduce((total, weapon) => total + weapon.damage, 0) >= VIABLE_DAMAGE
  );
}

/** The unit's weapons, and whether each can still fire this battle. */
function weaponStatus(
  unit: IUnitGameState,
  firepower: Readonly<Record<string, IWeaponFirepower>>,
): readonly (IWeaponFirepower & { readonly works: boolean })[] {
  const roster = Object.keys(firepower).map((id) => ({
    id,
    location: unit.weaponLocationById?.[id],
  }));
  const bins = usableAmmo(unit) ?? {};
  const asFought = withoutPassingBlocks(unit);
  return roster.map((weapon) => {
    const facts = entryAt(firepower, weapon.id);
    // No bin at all is a gap in the unit's data (some mortars, fluid guns and
    // infantry missiles), not spent ammunition.
    const spent =
      facts.ammoType !== undefined &&
      hasBinFor(bins, [facts.ammoType], weapon.id) &&
      getTotalAmmo(bins, facts.ammoType, weapon.id) === 0;
    return {
      ...facts,
      works:
        !spent && getLiveWeaponLegality(weapon, asFought, { roster }).legal,
    };
  });
}

/** False when the state lists no weapons: unknown is not the same as lost. */
function hasLostEveryWeapon(unit: IUnitGameState): boolean {
  const weapons = Object.entries(unit.weaponLocationById ?? {}).map(
    ([id, location]) => ({ id, location }),
  );
  const asFought = withoutPassingBlocks(unit);
  return (
    weapons.length > 0 &&
    weapons.every(
      (weapon) =>
        !getLiveWeaponLegality(weapon, asFought, {
          roster: weapons,
        }).legal,
    )
  );
}

/** A 'Mech, vehicle or aircraft that can no longer fight with its weapons. */
function hasNoViableWeapons(unit: IUnitGameState): boolean {
  const firepower = unit.weaponFirepowerById;
  if (!firepower) return hasLostEveryWeapon(unit);
  const weapons = weaponStatus(unit, firepower);
  return (
    areViable(weapons) && !areViable(weapons.filter((weapon) => weapon.works))
  );
}

/** A ProtoMech none of whose weapons works, whatever they are worth. */
function hasNoWorkingWeapon(unit: IUnitGameState): boolean {
  const firepower = unit.weaponFirepowerById;
  if (!firepower) return hasLostEveryWeapon(unit);
  return weaponStatus(unit, firepower).every((weapon) => !weapon.works);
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
    hasNoViableWeapons(unit)
  );
}

// A vehicle has four sides or six (SuperHeavyTank.java:423-455).
const VEHICLE_ARMORED_LOCATIONS = [
  SuperHeavyVehicleLocation.FRONT_RIGHT,
  SuperHeavyVehicleLocation.FRONT_LEFT,
  SuperHeavyVehicleLocation.REAR_RIGHT,
  SuperHeavyVehicleLocation.REAR_LEFT,
  VehicleLocation.FRONT,
  VehicleLocation.LEFT,
  VehicleLocation.RIGHT,
  VehicleLocation.REAR,
  VehicleLocation.TURRET,
  VehicleLocation.TURRET_2,
] as const;

/**
 * A location that has lost all its armor. One built without armor has none to
 * lose and never counts (Tank.java:2891-2907 asks for `getOArmor > 0`).
 */
function isVehicleCrippled(
  unit: IUnitGameState,
  state: CombatStateOf<'vehicle'>,
): boolean {
  const armor: Readonly<Record<string, number | undefined>> = state.armor;
  return (
    VEHICLE_ARMORED_LOCATIONS.some(
      (location) =>
        !state.unarmoredLocations?.includes(location) &&
        (state.destroyedLocations.includes(location) ||
          (armor[location] ?? 1) < 1),
    ) || hasNoViableWeapons(unit)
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
    hasNoViableWeapons(unit)
  );
}

function isSquadCrippled({
  troopers,
  squadSize,
}: CombatStateOf<'squad'>): boolean {
  return troopers.filter(({ alive }) => alive).length < squadSize * 0.5;
}

/**
 * The answer for each unit state already judged. A battle asks about the same
 * state many times over; a unit state is never changed in place, so a changed
 * unit is a new object and is judged again.
 */
const judged = new WeakMap<IUnitGameState, boolean>();

export function isUnitCrippled(unit: IUnitGameState): boolean {
  let crippled = judged.get(unit);
  if (crippled === undefined) {
    crippled = judgeCrippled(unit);
    judged.set(unit, crippled);
  }
  return crippled;
}

function judgeCrippled(unit: IUnitGameState): boolean {
  const combat = unit.combatState;
  switch (combat?.kind) {
    case 'vehicle':
      return isVehicleCrippled(unit, combat.state);
    case 'aero':
      return isAerospaceCrippled(unit, combat.state);
    case 'proto':
      return (
        unit.pilotWounds >= CRIPPLING_CREW_HITS || hasNoWorkingWeapon(unit)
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

/**
 * What a new turn notes of a unit that ended the last one crippled. The
 * computer reads it to judge who fired while crippled (`engine/aiHonor.ts`).
 */
export function crippledLastTurn(
  unit: IUnitGameState,
  lastTurn: number,
): Pick<IUnitGameState, 'crippledInTurn'> {
  return unit.crippledInTurn === undefined &&
    !unit.destroyed &&
    isUnitCrippled(unit)
    ? { crippledInTurn: lastTurn }
    : {};
}
