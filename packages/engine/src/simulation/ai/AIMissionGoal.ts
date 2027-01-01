/**
 * Where a computer's unit wants to be in a battle mission
 * (`objectives/battleMission.ts`). Every tier plays for the mission, as the
 * battle is lost otherwise; the units not needed for it simply fight.
 */
import type {
  GameSide,
  IGameState,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';

import { type IBoardSize, stepsToEdge } from '@/utils/gameplay/boardShape';
import { coordToKey, hexDistance, keyToCoord } from '@/utils/gameplay/hexMath';
import {
  canHoldPoint,
  CONTROL_RADIUS,
  missionExitEdge,
} from '@/utils/gameplay/objectives/battleMission';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { WayOut } from './AIWayOut';

export type MissionGoal =
  | { readonly hex: IHexCoordinate }
  | {
      readonly edge: 'north' | 'south';
      readonly size: IBoardSize;
      /** What each hex is from the edge for this unit; absent, its row counts. */
      readonly way?: WayOut;
    };

/** An enemy this near a point can stand at it next turn. */
const THREAT_RANGE = 6;

/**
 * Per hex, against 1000 for a shot at an enemy: a unit gives up a turn of
 * firing to reach a point, and one bound for an edge stops for nothing.
 */
const HEX_WEIGHT = 400;
const EDGE_WEIGHT = 1500;

/** Farther than any way out, for a hex that has none. */
const NO_WAY = 10_000;

/**
 * How far a spot is from where the unit wants to be: in hexes from a point, in
 * movement points from an edge.
 */
export function goalDistance(goal: MissionGoal, at: IHexCoordinate): number {
  if ('hex' in goal)
    return Math.max(0, hexDistance(at, goal.hex) - CONTROL_RADIUS);
  const rows = stepsToEdge(goal.size, at, goal.edge);
  if (!goal.way) return rows;
  return goal.way.get(coordToKey(at))?.cost ?? NO_WAY + rows;
}

export function missionGoalScore(
  goal: MissionGoal | undefined,
  destination: IHexCoordinate,
): number {
  if (!goal) return 0;
  const weight = 'hex' in goal ? HEX_WEIGHT : EDGE_WEIGHT;
  return -weight * goalDistance(goal, destination);
}

/** How many of a side's units a point asks for this turn; 0 leaves it alone. */
function unitsWanted(
  marker: NonNullable<IGameState['objectives']>[string],
  side: GameSide,
  own: readonly IUnitGameState[],
  enemies: readonly IUnitGameState[],
): number {
  const hex = keyToCoord(marker.hexKey);
  const near = (range: number) =>
    enemies.filter(({ position }) => hexDistance(position, hex) <= range)
      .length;
  // A base is worth half the force, and more than the enemies already there.
  if (marker.holdTurnsRequired > 0)
    return Math.max(Math.ceil(own.length / 2), near(CONTROL_RADIUS) + 1);
  // A point in hand stays in hand while no enemy can reach it.
  return marker.controlSide === `${side}` && near(THREAT_RANGE) === 0
    ? 0
    : near(CONTROL_RADIUS) + 1;
}

/**
 * The goal of one unit, given what its side can see. The nearest units go to
 * each point in turn, so every unit of a side reads the same plan.
 */
export function missionGoalFor(
  state: Pick<IGameState, 'mission' | 'objectives'>,
  units: Readonly<Record<string, IUnitGameState>>,
  unit: IUnitGameState,
  size: IBoardSize,
): MissionGoal | undefined {
  if (!state.mission) return undefined;
  const edge = missionExitEdge(state, unit.id);
  if (edge) return { edge, size };

  const fit = Object.values(units).filter(canHoldPoint);
  const own = fit.filter(({ side }) => side === unit.side);
  const enemies = Object.values(units).filter(
    (other) => other.side !== unit.side && getUnitOperability(other).onField,
  );
  const free = new Set(own.map(({ id }) => id));
  const markers = Object.values(state.objectives ?? {}).sort(
    (a, b) =>
      Number(a.controlSide === `${unit.side}`) -
        Number(b.controlSide === `${unit.side}`) || a.id.localeCompare(b.id),
  );
  for (const marker of markers) {
    const hex = keyToCoord(marker.hexKey);
    const chosen = own
      .filter(({ id }) => free.has(id))
      .map(({ id, position }) => ({ id, away: hexDistance(position, hex) }))
      .sort((a, b) => a.away - b.away || a.id.localeCompare(b.id))
      .slice(0, unitsWanted(marker, unit.side, own, enemies));
    for (const { id } of chosen) {
      if (id === unit.id) return { hex };
      free.delete(id);
    }
  }
  return undefined;
}
