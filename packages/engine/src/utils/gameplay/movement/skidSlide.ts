/**
 * Where a skid or sideslip takes a unit and what it meets on the way (MegaMek
 * 48fcb2f64 TWGameManager.processSkid, :4730-5520). It plans: it draws only
 * the dice of the units in the way, and applies no damage.
 */
import type {
  Facing,
  IHex,
  IHexCoordinate,
  IHexGrid,
  MovementTravelMode,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { isFoliage } from '@/utils/gameplay/foliage';
import { coordToKey, hexEquals, hexNeighbor } from '@/utils/gameplay/hexMath';

import type { pilotMovementFacts } from './costContext';

import { standingBuildingOf } from '../buildingShelter';
import { computeBuildingDamageTerrainChange } from '../damageableCover';
import { type D6Roller, roll2d6 } from '../diceTypes';
import { getMovementStepCostBreakdown } from './calculations';
import { footing } from './fallDrop';
import {
  hasTerrainFeature,
  hasOverloadedBuildingFeature,
  terrainFeaturesFromTag,
  terrainLevelFromFeatures,
} from './terrainFeatureQueries';
import { isPavementSurfaceFeature } from './terrainRules';
import { vehicleBarringFeature } from './vehicleTerrain';

/** A unit that may be in the way. */
export interface ISlideObstacle {
  readonly unitId: string;
  readonly position: IHexCoordinate;
  readonly kind: 'mek' | 'vehicle' | 'infantry' | 'protomek';
  /** Height above its own hex, for a unit that flies. */
  readonly altitude?: number;
  /** It has not moved this turn, so it may get out of the way. */
  readonly canAvoid: boolean;
}

export interface ISlideInput {
  readonly grid: IHexGrid;
  readonly mode: MovementTravelMode;
  /** A 'Mech on its feet. */
  readonly isMek: boolean;
  /** Skid damage for every hex it slides; a 'Mech takes it when left out. */
  readonly isHurt?: boolean;
  readonly tonnage: number;
  /** What a building it runs into takes: the damage of its charge. */
  readonly wallDamage: number;
  /** What the vehicle and its driver change about prohibited terrain. */
  readonly driver?: ReturnType<typeof pilotMovementFacts>;
  /** Flotation hull or fully amphibious: water does not wreck it. */
  readonly amphibious?: boolean;
  /** Fully amphibious: MegaMek never counts its weight on a roof. */
  readonly fullyAmphibious?: boolean;
  /** Height above the start hex of a flying VTOL or WiGE; 0 on the ground. */
  readonly altitude: number;
  readonly start: IHexCoordinate;
  readonly direction: Facing;
  readonly distance: number;
  readonly obstacles: readonly ISlideObstacle[];
  /** Who must leave the hex the unit ends in, by the stacking limits. */
  readonly mustLeave: (end: IHexCoordinate) => readonly string[];
  /** Target number to get out of the way; null when the unit cannot. */
  readonly avoidTarget: (unitId: string) => number | null;
  /** Target number of the unintended charge; null when it is impossible. */
  readonly chargeTarget: (unitId: string) => number | null;
  readonly d6Roller: D6Roller;
}

export type SlideConsequence =
  /** The next hex is off the map; the unit leaves the battle. */
  | { readonly type: 'board_edge'; readonly hex: IHexCoordinate }
  /** Ran into a rise: damage in groups on the side facing it, and a stop. */
  | {
      readonly type: 'higher_ground';
      readonly hex: IHexCoordinate;
      readonly groups: readonly number[];
    }
  /** Fell off a drop into the hex and stopped there. */
  | {
      readonly type: 'fall';
      readonly hex: IHexCoordinate;
      readonly levels: number;
    }
  | {
      readonly type: 'avoided';
      readonly unitId: string;
      readonly targetNumber?: number;
      readonly roll?: number;
    }
  /** An unintended charge; a hit ends the slide in the target's hex. */
  | {
      readonly type: 'charge';
      readonly unitId: string;
      readonly hex: IHexCoordinate;
      readonly targetNumber: number | null;
      readonly roll: number;
      readonly hit: boolean;
    }
  /** A fuel tank, or a building the board gives no CF: stopped in front. */
  | { readonly type: 'building'; readonly hex: IHexCoordinate }
  /** Slid over infantry in a building: one blow. */
  | {
      readonly type: 'run_over';
      readonly unitId: string;
      readonly damage: number;
    }
  /** Went into the wall of a building; a flyer stays in front of it. */
  | {
      readonly type: 'wall';
      readonly hex: IHexCoordinate;
      readonly damage: number;
      /** It hit a unit in there, so only the infantry inside feels the wall. */
      readonly spent: boolean;
      readonly flying: boolean;
    }
  /** Its weight breaks the roof it is on, and it goes down with it. */
  | { readonly type: 'roof'; readonly hex: IHexCoordinate }
  /** A flyer ran into terrain or woods: it crashes where it is. */
  | { readonly type: 'air_crash'; readonly hex: IHexCoordinate }
  /** A flyer met a unit at its height: stopped in front, no damage. */
  | {
      readonly type: 'air_blocked';
      readonly hex: IHexCoordinate;
      readonly unitId: string;
    }
  /** Entered ground it cannot be on: damaged, immobile, or sunk. */
  | {
      readonly type: 'prohibited_terrain';
      readonly hex: IHexCoordinate;
      readonly groups: readonly number[];
      readonly sinks: boolean;
    }
  | { readonly type: 'bogged_down'; readonly hex: IHexCoordinate }
  /** A unit there is no room for in the final hex is pushed on. */
  | {
      readonly type: 'displace';
      readonly unitId: string;
      readonly hex: IHexCoordinate;
      readonly direction: Facing;
    }
  | { readonly type: 'skid_damage'; readonly groups: readonly number[] };

export interface ISlidePlan {
  /** The hexes entered, in order, without the start. */
  readonly entered: readonly IHexCoordinate[];
  readonly end: IHexCoordinate;
  readonly consequences: readonly SlideConsequence[];
}

/** Damage split into groups of five. */
export function groupsOfFive(damage: number): readonly number[] {
  return Array.from({ length: Math.ceil(damage / 5) }, (_, index) =>
    Math.min(5, damage - index * 5),
  );
}

const featuresOf = (hex: IHex) => terrainFeaturesFromTag(hex.terrain);
const isWooded = (hex: IHex) =>
  featuresOf(hex).some((feature) => feature.level > 0 && isFoliage(feature));
const isPaved = (hex: IHex) =>
  featuresOf(hex).some(
    (feature) => feature.level > 0 && isPavementSurfaceFeature(feature),
  );
const buildingLevel = (hex: IHex) =>
  terrainLevelFromFeatures(featuresOf(hex), TerrainType.Building) ?? 0;

/**
 * Walk the slide hex by hex. Each hex costs 1 plus its terrain out of the
 * distance (processSkid :4778).
 */
export function planSlide(input: ISlideInput): ISlidePlan {
  const { grid, direction, isMek, mode } = input;
  const startHex = grid.hexes.get(coordToKey(input.start));
  const entered: IHexCoordinate[] = [];
  const consequences: SlideConsequence[] = [];
  if (!startHex) return { entered, end: input.start, consequences };

  const flying = input.altitude > 0;
  const height = startHex.elevation + input.altitude;
  const skims = mode === 'hover' || mode === 'wige';
  const groundOf = (hex: IHex): number =>
    skims || flying || input.amphibious === true
      ? hex.elevation
      : footing(grid, hex.coord, hex.elevation);
  let current = startHex;
  /** The level it slides at: the ground's, or the roof's it is on. */
  let level = groundOf(startHex);
  let remaining = input.distance;
  let slid = 0;

  while (remaining > 0) {
    const coord = hexNeighbor(current.coord, direction);
    const next = grid.hexes.get(coordToKey(coord));
    if (!next) {
      // push_off_board is on by default (GameOptions.java:85): the unit is
      // gone, so nothing after this happens (TWGameManager.java:4749-4783).
      consequences.push({ type: 'board_edge', hex: coord });
      return { entered, end: current.coord, consequences };
    }
    const cost = getMovementStepCostBreakdown(
      grid,
      coord,
      mode,
      undefined,
      isMek ? {} : input.driver,
    );
    remaining -= 1 + (Number.isFinite(cost.terrainCost) ? cost.terrainCost : 0);

    if (flying) {
      const blocker = airBlocker(input, next, height);
      if (blocker) {
        consequences.push(...blocker);
        break;
      }
    }
    // The hex as the slide leaves it: a wall that gives way is rubble.
    let ground = next;
    let through = false;
    if (!flying) {
      const from = level;
      const to = groundOf(next);
      if (from < to) {
        consequences.push({
          type: 'higher_ground',
          hex: coord,
          groups: groupsOfFive(Math.floor((input.tonnage + 19) / 20)),
        });
        break;
      }
      // A roof catches a unit that comes from at least as high.
      const roof = to + buildingLevel(next);
      through = from < roof;
      if (through && !standingBuildingOf(next.terrain)) {
        consequences.push({ type: 'building', hex: coord });
        break;
      }
      if (!through && from - roof > 1) {
        entered.push(coord);
        consequences.push({ type: 'fall', hex: coord, levels: from - roof });
        // MegaMek compares heights above each one's own ground, so a fall from
        // open ground never loads the roof (TWGameManager.java:24852).
        if (from - groundOf(current) >= roof - to && overloads(input, next)) {
          consequences.push({ type: 'roof', hex: coord });
        }
        current = next;
        break;
      }
      level = through ? to : roof;
    }

    const charged = !flying && meetUnits(input, coord, consequences, through);
    if (through) {
      consequences.push({
        type: 'wall',
        hex: coord,
        damage: input.wallDamage,
        spent: charged,
        flying: false,
      });
      ground = afterWall(input, next);
    }
    if (charged || (through && standingBuildingOf(ground.terrain))) {
      entered.push(coord);
      current = next;
      break;
    }

    const previous = current;
    current = next;
    entered.push(coord);
    slid++;
    if (flying) continue;
    // Its own weight on the roof (TWGameManager.java:5345-5350).
    if (!through && overloads(input, next)) {
      consequences.push({ type: 'roof', hex: coord });
      break;
    }

    const alongRoad = isPaved(previous) && isPaved(ground);
    const wet =
      !skims && footing(grid, next.coord, next.elevation) < next.elevation;
    const sinks = wet && input.amphibious !== true;
    if (
      !isMek &&
      !alongRoad &&
      (sinks ||
        vehicleBarringFeature(featuresOf(ground), mode, input.driver ?? {}))
    ) {
      consequences.push({
        type: 'prohibited_terrain',
        hex: coord,
        groups: groupsOfFive(Math.floor((input.tonnage + 4) / 5)),
        sinks,
      });
      break;
    }
    // Water ends a skid of anything that does not ride on it.
    if (wet) break;
    if (
      !skims &&
      hasTerrainFeature(featuresOf(ground), TerrainType.Swamp) &&
      !alongRoad
    ) {
      consequences.push({ type: 'bogged_down', hex: coord });
      break;
    }
  }

  const end = current.coord;
  if (!flying && entered.length > 0) {
    for (const unitId of input.mustLeave(end)) {
      consequences.push({ type: 'displace', unitId, hex: end, direction });
    }
  }
  // Half the falling damage for every hex slid (processSkid :5466-5495).
  if ((input.isHurt ?? isMek) && slid > 0) {
    consequences.push({
      type: 'skid_damage',
      groups: groupsOfFive(
        slid * Math.ceil(Math.round(input.tonnage / 10) / 2),
      ),
    });
  }
  return { entered, end, consequences };
}

/** Whether the roof in this hex is too weak for the unit. */
function overloads(input: ISlideInput, hex: IHex): boolean {
  return (
    input.fullyAmphibious !== true &&
    hasOverloadedBuildingFeature(featuresOf(hex), input.tonnage)
  );
}

/** A building hex once the slide has struck its wall. */
function afterWall({ grid, wallDamage }: ISlideInput, hex: IHex): IHex {
  const change = computeBuildingDamageTerrainChange({
    grid,
    coord: hex.coord,
    damage: wallDamage,
    attackerId: '',
  });
  return change ? { ...hex, terrain: change.terrain } : hex;
}

/**
 * What stops a flying vehicle before the next hex (processSkid :4825-4900). It
 * strikes a building and then crashes in front of it
 * (AirborneVehicleCrashHandler.java:192-243).
 */
function airBlocker(
  input: ISlideInput,
  next: IHex,
  height: number,
): readonly SlideConsequence[] | undefined {
  const hex = next.coord;
  const above = height - next.elevation;
  // A WiGE rides up over ground level with it; woods stand two levels high.
  if (above < 0 || (isWooded(next) && (input.mode === 'wige' || above <= 2))) {
    return [{ type: 'air_crash', hex }];
  }
  if (buildingLevel(next) > 0 && buildingLevel(next) >= above) {
    return standingBuildingOf(next.terrain)
      ? [
          {
            type: 'wall',
            hex,
            damage: input.wallDamage,
            spent: false,
            flying: true,
          },
          { type: 'air_crash', hex },
        ]
      : [{ type: 'building', hex }];
  }
  const unit = input.obstacles.find(
    (other) =>
      hexEquals(other.position, hex) &&
      (other.kind === 'mek' ? 2 : 1) + (other.altitude ?? 0) >= above,
  );
  return unit ? [{ type: 'air_blocked', hex, unitId: unit.unitId }] : undefined;
}

/**
 * The units in the next hex of a ground slide, in order: each may get out of
 * the way, else a 'Mech or vehicle is charged, and infantry in a building the
 * slide goes into is run over. True when a charge hits.
 */
function meetUnits(
  input: ISlideInput,
  hex: IHexCoordinate,
  consequences: SlideConsequence[],
  intoBuilding: boolean,
): boolean {
  let stopped = false;
  for (const other of input.obstacles) {
    if (!hexEquals(other.position, hex) || (other.altitude ?? 0) > 1) continue;
    const { unitId } = other;
    if (other.canAvoid) {
      if (other.kind === 'infantry' || other.kind === 'protomek') {
        consequences.push({ type: 'avoided', unitId });
        continue;
      }
      const targetNumber = input.avoidTarget(unitId);
      if (targetNumber !== null) {
        const roll = roll2d6(input.d6Roller).total;
        if (roll >= targetNumber) {
          consequences.push({ type: 'avoided', unitId, targetNumber, roll });
          continue;
        }
      }
    }
    if (other.kind === 'infantry' && intoBuilding) {
      // TWGameManager.java:5198-5222.
      const damage = Math.round(input.tonnage / 5);
      consequences.push({ type: 'run_over', unitId, damage });
    }
    if (other.kind !== 'mek' && other.kind !== 'vehicle') continue;
    const targetNumber = input.chargeTarget(unitId);
    const roll = roll2d6(input.d6Roller).total;
    const hit = targetNumber !== null && roll >= targetNumber;
    consequences.push({
      type: 'charge',
      unitId,
      hex,
      targetNumber,
      roll,
      hit,
    });
    stopped ||= hit;
  }
  return stopped;
}
