/**
 * Which steps of a move break through a building's wall, and what is rolled
 * there (MegaMek 48fcb2f64 Entity.java:9703-9895, MovePathHandler.java:
 * 4675-4715). Rolls nothing; `gameSessionBuildingEntry.ts` plays it out.
 */
import type {
  IGameEvent,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { isLargeSupportVehicle } from '@/utils/construction/vehicle/engine';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { builtClass, standingBuildingOf } from '../buildingShelter';
import { isSmallUnit } from '../infantry/identity';
import { createEnteringBuildingPSR } from '../pilotingSkillRolls';
import { terrainAt } from './terrainFeatureQueries';

/** The unit facts the walls read, captured before the move. */
export type IWallMover = Pick<
  Partial<IUnitGameState>,
  | 'combatState'
  | 'isAirborne'
  | 'lamAirMekAltitude'
  | 'tonnage'
  | 'unitQuirks'
  | 'unitType'
>;

interface IWallStep {
  readonly kind: string;
  readonly index: number;
  readonly from?: IHexCoordinate;
  readonly to?: IHexCoordinate;
  readonly direction?: string;
}

/** What light, medium, heavy and hardened add to the roll (Entity.java:9824). */
const CLASS_MODIFIER = [0, 1, 2, 5];
const SUPERHEAVY_MODIFIER = 4;
const OVERSIZED_MODIFIER = 1;

/** Hexes moved, this one included, and what they add (Entity.java:9868-9880). */
const DISTANCE_MODIFIER: readonly (readonly [number, number])[] = [
  [25, 6],
  [18, 5],
  [10, 4],
  [7, 3],
  [5, 2],
  [3, 1],
];

const isBackwards = ({ direction }: IWallStep): boolean =>
  direction?.includes('backward') === true;

/** The hexes entered up to `step`, since the last change of gear. */
function hexesInto(steps: readonly IWallStep[], step: IWallStep): number {
  let hexes = 0;
  let backwards = false;
  for (const taken of steps) {
    if (taken.index > step.index) break;
    if (taken.kind !== 'forward' && taken.kind !== 'lateral') continue;
    if (isBackwards(taken) !== backwards) hexes = 0;
    backwards = isBackwards(taken);
    hexes += 1;
  }
  return hexes;
}

/** Levels the unit is above the ground of its hex. */
function altitudeOf(unit: IWallMover): number {
  const combat = unit.combatState;
  return combat?.kind === 'vehicle' || combat?.kind === 'proto'
    ? (combat.state.altitude ?? 0)
    : (unit.lamAirMekAltitude ?? 0);
}

/** What a unit takes that fails its roll: a tenth of the factor, rounded up. */
export function harmOfWall(constructionFactor: number): number {
  return Math.ceil(constructionFactor / 10);
}

/**
 * What the building loses to a unit of `mass` tons breaking in: a tenth of it,
 * rounded up, twice that for a large support vehicle, 1 for a ProtoMech.
 */
export function damageToWall(
  unit: IWallMover,
  mass: number,
  brush: boolean,
): number {
  if (brush) return 1;
  const large =
    unit.combatState?.kind === 'vehicle' &&
    unit.unitType === 'Support Vehicle' &&
    isLargeSupportVehicle(mass, unit.combatState.state.motionType);
  return Math.ceil(mass / 10) * (large ? 2 : 1);
}

/**
 * The wall `step` breaks through: 'brush' for a ProtoMech, which rolls
 * nothing, or the roll of any other unit. Infantry uses the door, a jump lands
 * on the roof, and a ProtoMech goes from building to building freely
 * (Entity.java:9777-9781).
 */
export function wallOf(input: {
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly unit: IWallMover | undefined;
  readonly step: IWallStep;
  readonly steps: readonly IWallStep[];
  /** The battle's log: a damaged building keeps the class it was built as. */
  readonly events?: readonly IGameEvent[];
  /** Hexes of the turn's earlier orders, before a fall. */
  readonly hexesBefore?: number;
}) {
  const { grid, step, unit, unitId } = input;
  if ((step.kind !== 'forward' && step.kind !== 'lateral') || !step.to)
    return undefined;
  const building = standingBuildingOf(terrainAt(grid, step.to));
  if (
    !unit ||
    !building ||
    unit.isAirborne ||
    unit.combatState?.kind === 'aero' ||
    altitudeOf(unit) >= building.level ||
    isSmallUnit(unit)
  )
    return undefined;
  if (unit.combatState?.kind === 'proto') {
    return standingBuildingOf(terrainAt(grid, step.from)) ? undefined : 'brush';
  }
  const built = builtClass(
    input.events ?? [],
    step.to,
    building.constructionFactor,
  );
  const hexes = hexesInto(input.steps, step) + (input.hexesBefore ?? 0);
  const superheavy =
    isBattleMechLikeUnitType(unit.unitType) &&
    unit.tonnage !== undefined &&
    isSuperHeavy(unit.tonnage);
  return createEnteringBuildingPSR(
    unitId,
    step.index,
    (CLASS_MODIFIER[built - 1] ?? 0) +
      (DISTANCE_MODIFIER.find(([from]) => hexes >= from)?.[1] ?? 0) +
      (superheavy ? SUPERHEAVY_MODIFIER : 0) +
      (unit.unitQuirks?.includes('oversized') ? OVERSIZED_MODIFIER : 0),
  );
}
