/**
 * What brings a flying VTOL or WiGE down, and what the fall does (MegaMek
 * 48fcb2f64 AirborneVehicleCrashHandler.java:378-440, 545-745 and
 * TWGameManager.java:22525-22745). Altitude counts from the ground of the hex.
 */
import type {
  IHexGrid,
  IUnitGameState,
  IVehicleCombatState,
  IVTOLCrashCheckPayload,
  VehicleAttackDirection,
  VehicleCritKind,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { itemAt } from '@/utils/indexed';

import { pilotingFatigueModifier } from './crewFatigue';
import { type D6Roller } from './diceTypes';
import { computeEffectiveMP } from './motiveDamage';
import { hasPilotingAptitude, rollSkillDice } from './naturalAptitude';
import { weatherPilotingModifiers } from './pilotingSkillRolls/weatherModifiers';
import { terrainFeaturesAt } from './sessionTerrain';
import { shockPilotingModifier } from './tasers';
import { lowestAltitude } from './vehicleAltitude';
import { vehicleDrivingModifier } from './vehicleDrivingModifier';

/** A vehicle part way through a hit: its own state and the rest of the unit. */
export interface IStruckVehicle {
  readonly vehicle: IVehicleCombatState;
  readonly unit: IUnitGameState;
}

export interface IFlight {
  readonly before: IVehicleCombatState;
  readonly after: IStruckVehicle;
  /** Critical hits of this hit, in the order they were rolled. */
  readonly criticals: readonly VehicleCritKind[];
  readonly grid: IHexGrid | undefined;
  readonly tonnage: number;
  readonly fusionEngine: boolean;
  readonly d6: D6Roller;
  readonly report: (payload: IVTOLCrashCheckPayload) => void;
  /** Hit the vehicle for one group of falling damage. */
  readonly strike: (
    struck: IStruckVehicle,
    side: VehicleAttackDirection,
    damage: number,
    rerollRotor: boolean,
  ) => IStruckVehicle;
}

/** No soft or broken ground, and no water, for a VTOL (`:403-411`). */
const VTOL_CANNOT_LAND: readonly TerrainType[] = [
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Mud,
  TerrainType.Rubble,
  TerrainType.Water,
];
/** A WiGE treats water as clear ground (`:66-71`, `:452-470`). */
const WIGE_CANNOT_LAND: readonly TerrainType[] = [
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.HeavyIndustrial,
  TerrainType.Mud,
  TerrainType.PlantedField,
  TerrainType.Rubble,
  TerrainType.Sand,
  TerrainType.Snow,
  TerrainType.Swamp,
];

/** The side a fall lands on, by the hexsides it turned (`:611-630`). */
const FALL_SIDE: readonly VehicleAttackDirection[] = [
  'front',
  'right',
  'right',
  'rear',
  'left',
  'left',
];

function level(features: readonly ITerrainFeature[], type: TerrainType) {
  return features.find((feature) => feature.type === type)?.level ?? 0;
}

function hasAny(
  features: readonly ITerrainFeature[],
  types: readonly TerrainType[],
): boolean {
  return types.some((type) => level(features, type) > 0);
}

/** The roof or bridge the vehicle comes down on, or the ground. */
function floorBelow(
  features: readonly ITerrainFeature[],
  altitude: number,
): number {
  const building = level(features, TerrainType.Building);
  if (building > 0) return Math.min(building, altitude);
  const bridge = level(features, TerrainType.Bridge);
  return bridge > altitude ? 0 : bridge;
}

function canRollToLand(
  features: readonly ITerrainFeature[],
  isWiGE: boolean,
): boolean {
  if (!isWiGE) {
    return (
      !hasAny(features, VTOL_CANNOT_LAND) &&
      !features.some((feature) => feature.fuelTankElevation !== undefined)
    );
  }
  return (
    hasAny(features, [
      TerrainType.Building,
      TerrainType.Pavement,
      TerrainType.Road,
    ]) ||
    (level(features, TerrainType.Rough) <= 1 &&
      !hasAny(features, WIGE_CANNOT_LAND))
  );
}

/**
 * Driving skill, damage, VDNI, a tired crew, a taser and the weather, for the rolls that
 * take nothing from `calculatePSRModifiers`, which adds the last three itself
 * (Entity.getBasePilotingRoll, Entity.java:8982-9062).
 */
export function drivingTarget(struck: IStruckVehicle): number {
  const { unit, vehicle } = struck;
  const weather = weatherPilotingModifiers(
    unit.pilotingWeather,
    unit.abilities ?? [],
    unit.designatedEnvironment,
    { motionType: vehicle.motionType, aloft: (vehicle.altitude ?? 0) > 0 },
  );
  return weather.reduce(
    (target, { value }) => target + value,
    (unit.piloting ?? 5) +
      vehicleDrivingModifier(struck) +
      pilotingFatigueModifier(unit) +
      shockPilotingModifier(unit),
  );
}

function atAltitude(
  { unit, vehicle }: IStruckVehicle,
  altitude: number,
): IStruckVehicle {
  return { unit, vehicle: { ...vehicle, altitude } };
}

/**
 * Drop the vehicle to the floor of its hex. A VTOL that falls into water, or
 * loses structure without a fusion engine, is lost; a WiGE is lost where it
 * could not have landed.
 */
function crash(
  flight: IFlight,
  struck: IStruckVehicle,
  roll: Pick<IVTOLCrashCheckPayload, 'roll' | 'targetNumber'> = {},
  rerollRotor = false,
): IStruckVehicle {
  const { d6, grid, tonnage } = flight;
  const { unit, vehicle } = struck;
  const isWiGE = vehicle.motionType === GroundMotionType.WIGE;
  const altitude = vehicle.altitude ?? 0;
  const features = terrainFeaturesAt(grid, unit.position);
  const floor = floorBelow(features, altitude);
  const fall = altitude - floor;
  if (fall <= 0) return struck;

  const turned = d6() - 1;
  const water =
    !isWiGE && floor === 0 && level(features, TerrainType.Water) > 0;
  // Ice holds on a 1 to 3.
  const drowned = water && !(level(features, TerrainType.Ice) > 0 && d6() <= 3);
  const fallDamage = Math.round(tonnage / 10) * (fall + 1);
  flight.report({
    unitId: unit.id,
    altitude,
    fallDamage: drowned ? 0 : fallDamage,
    result: 'crashed',
    altitudeAfter: floor,
    ...roll,
    facing: (unit.facing + turned) % 6,
  });
  let fallen = atAltitude(struck, floor);
  if (drowned) return destroyed(fallen, 'sinking');

  const hull = hullStructure(vehicle);
  for (
    let left = fallDamage;
    left > 0 && !fallen.vehicle.destroyed;
    left -= 5
  ) {
    fallen = flight.strike(
      fallen,
      itemAt(FALL_SIDE, turned),
      Math.min(5, left),
      rerollRotor,
    );
  }
  const lost = isWiGE
    ? !canLandIn(features)
    : !flight.fusionEngine && hullStructure(fallen.vehicle) < hull;
  return lost ? destroyed(fallen, 'crash') : fallen;
}

/** Clear, paved or water ground, where a WiGE sets down (Tank.java:1041-1049). */
function canLandIn(features: readonly ITerrainFeature[]): boolean {
  return features.every(({ type, level: depth }) =>
    depth > 0
      ? [
          TerrainType.Clear,
          TerrainType.Pavement,
          TerrainType.Road,
          TerrainType.Water,
          // Not base terrains (Hex.java:710-733, Terrains.java:704-709).
          TerrainType.Trench,
          TerrainType.Rampart,
        ].includes(type)
      : true,
  );
}

/** Structure of the hull sides, without rotor and turret. */
function hullStructure({ structure }: IVehicleCombatState): number {
  return Object.entries(structure).reduce(
    (sum, [location, points]) =>
      /rotor|turret/i.test(location) ? sum : sum + (points ?? 0),
    0,
  );
}

function destroyed(
  { unit, vehicle }: IStruckVehicle,
  destructionCause: 'crash' | 'sinking',
): IStruckVehicle {
  return vehicle.destroyed
    ? { unit, vehicle }
    : { unit, vehicle: { ...vehicle, destroyed: true, destructionCause } };
}

function drivingRoll(flight: IFlight, { unit }: IStruckVehicle): number {
  return rollSkillDice(flight.d6, hasPilotingAptitude(unit.abilities)).total;
}

/** Set down at once: a driving roll, 4 harder for a VTOL, or a crash. */
export function forceLanding(
  flight: IFlight,
  struck: IStruckVehicle,
): IStruckVehicle {
  const { unit, vehicle } = struck;
  const altitude = vehicle.altitude ?? 0;
  const isWiGE = vehicle.motionType === GroundMotionType.WIGE;
  const features = terrainFeaturesAt(flight.grid, unit.position);
  const floor = floorBelow(features, altitude);
  if (altitude <= floor) return struck;
  if (!canRollToLand(features, isWiGE)) return crash(flight, struck, {}, true);

  const targetNumber = drivingTarget(struck) + (isWiGE ? 0 : 4);
  const roll = drivingRoll(flight, struck);
  if (roll < targetNumber) {
    return crash(flight, struck, { targetNumber, roll }, true);
  }
  flight.report({
    unitId: unit.id,
    altitude,
    fallDamage: 0,
    result: 'landed',
    altitudeAfter: floor,
    targetNumber,
    roll,
  });
  return atAltitude(struck, floor);
}

/**
 * A hit pilot keeps the height on a driving roll or loses a level. A VTOL that
 * cannot sink, or not further than that, crashes
 * (TWGameManager.java:22681-22702).
 */
function steadyFlight(flight: IFlight, struck: IStruckVehicle): IStruckVehicle {
  const altitude = struck.vehicle.altitude ?? 0;
  const targetNumber = drivingTarget(struck);
  const roll = drivingRoll(flight, struck);
  if (roll >= targetNumber) return struck;
  const canSinkFrom = (height: number) =>
    height >
    lowestAltitude(
      terrainFeaturesAt(flight.grid, struck.unit.position),
      height,
    );
  if (!canSinkFrom(altitude)) {
    return crash(flight, struck, { targetNumber, roll });
  }
  flight.report({
    unitId: struck.unit.id,
    altitude,
    fallDamage: 0,
    result: 'dropped',
    altitudeAfter: altitude - 1,
    targetNumber,
    roll,
  });
  const lower = atAltitude(struck, altitude - 1);
  return canSinkFrom(altitude - 1) ? lower : crash(flight, lower);
}

/** Whether a hit brings a flying vehicle down, and what is left of it then. */
export function resolveAirborneConsequences(flight: IFlight): IStruckVehicle {
  const { after, before, criticals } = flight;
  const { vehicle } = after;
  if (vehicle.destroyed || (vehicle.altitude ?? 0) <= 0) return after;
  if (criticals.includes('rotor_destroyed')) {
    return crash(flight, after, {}, true);
  }
  const cannotFly =
    computeEffectiveMP(before.motive).cruiseMP > 0 &&
    computeEffectiveMP(vehicle.motive).cruiseMP === 0;
  if (cannotFly) {
    // Only an engine hit leaves a WiGE a landing roll.
    return vehicle.motionType === GroundMotionType.WIGE &&
      !criticals.includes('engine_hit')
      ? crash(flight, after)
      : forceLanding(flight, after);
  }
  return criticals.includes('pilot_hit') ? steadyFlight(flight, after) : after;
}

/**
 * A hovercraft that can no longer move sinks in open water
 * (TWGameManager.java:31738-31752).
 */
export function sinkStoppedHovercraft(
  struck: IStruckVehicle,
  grid: IHexGrid | undefined,
): IStruckVehicle {
  const { unit, vehicle } = struck;
  if (
    vehicle.motionType !== GroundMotionType.HOVER ||
    computeEffectiveMP(vehicle.motive).cruiseMP > 0
  ) {
    return struck;
  }
  const features = terrainFeaturesAt(grid, unit.position);
  return level(features, TerrainType.Water) > 0 &&
    level(features, TerrainType.Ice) === 0
    ? destroyed(struck, 'sinking')
    : struck;
}

/**
 * A VTOL or WiGE that sideslips into terrain comes down where it is with a
 * tenth of its weight for every hex moved (TW p.68,
 * AirborneVehicleCrashHandler.java:107-109, 725-760). It is lost on ground it
 * cannot land on, and a VTOL without a fusion engine that loses hull
 * structure.
 */
export function sideslipCrash(
  flight: IFlight,
  struck: IStruckVehicle,
  hexesMoved: number,
  side: VehicleAttackDirection,
): IStruckVehicle {
  const { unit, vehicle } = struck;
  const isWiGE = vehicle.motionType === GroundMotionType.WIGE;
  const features = terrainFeaturesAt(flight.grid, unit.position);
  const damage = Math.ceil((hexesMoved * flight.tonnage) / 10);
  flight.report({
    unitId: unit.id,
    altitude: vehicle.altitude ?? 0,
    fallDamage: damage,
    result: 'crashed',
    altitudeAfter: 0,
  });
  const hull = hullStructure(vehicle);
  let fallen = atAltitude(struck, 0);
  for (let left = damage; left > 0 && !fallen.vehicle.destroyed; left -= 5) {
    fallen = flight.strike(fallen, side, Math.min(5, left), false);
  }
  const lost = isWiGE
    ? !canLandIn(features)
    : !canRollToLand(features, false) ||
      (!flight.fusionEngine && hullStructure(fallen.vehicle) < hull);
  return lost ? destroyed(fallen, 'crash') : fallen;
}
