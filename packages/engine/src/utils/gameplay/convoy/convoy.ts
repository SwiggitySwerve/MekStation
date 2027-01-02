/**
 * A convoy as every battle has it: its trucks and the road they drive on. MekHQ
 * e7adc2c gives a convoy no Battle Value, so the forces are never measured
 * against it.
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type {
  EncounterMission,
  MissionSide,
} from '@/types/scenario/BattleMission';

import type { IBoardSize } from '../boardShape';

import { PLAYER_DEPLOY_ROW } from '../deployRows';

/** The published unarmed Flatbed Truck (Introductory, wheeled 5/8). */
export const CONVOY_TRUCK = 'vehicles:flatbed-truck';
export const CONVOY_SIZE = 4;

/**
 * The start rows of a recorded battle against a convoy, undefined for any
 * other: as in MekHQ's "Convoy Interdiction" the trucks and their enemy start
 * on opposite edges of the map.
 */
export const convoyDeployRow = (
  mission: EncounterMission | undefined,
  radius: number,
): number | undefined => (mission?.kind === 'convoy' ? radius - 1 : undefined);

/** The scenario type of a campaign battle against a convoy. */
export const CONVOY_INTERDICTION = 'convoy_interdiction';

/** The units a battle's enemy brings on top of its strength. */
export const convoyTrucksIn = (
  battle: { readonly scenarioType: string } | undefined,
): readonly { readonly unitRef: string }[] =>
  battle?.scenarioType === CONVOY_INTERDICTION
    ? Array.from({ length: CONVOY_SIZE }, () => ({ unitRef: CONVOY_TRUCK }))
    : [];

/**
 * The road, hex by hex with its height: along the row the trucks start on and
 * from its middle to the far edge. Each hex is within one level of the last,
 * the most a vehicle climbs. `heightAt` is undefined off the map.
 */
export function convoyRoad(
  side: MissionSide,
  { radius, halfWidth = radius }: IBoardSize,
  heightAt: (hex: IHexCoordinate) => number | undefined,
  deployRow = PLAYER_DEPLOY_ROW,
): readonly { readonly hex: IHexCoordinate; readonly elevation: number }[] {
  const road: { hex: IHexCoordinate; elevation: number }[] = [];
  const pave = (hex: IHexCoordinate, from?: number): number | undefined => {
    const height = heightAt(hex);
    if (height === undefined) return from;
    const elevation =
      from === undefined
        ? height
        : Math.min(from + 1, Math.max(from - 1, height));
    road.push({ hex, elevation });
    return elevation;
  };

  const start = side === 'player' ? deployRow : -deployRow;
  // The middle column of row r is -r / 2.
  const column = deployRow === PLAYER_DEPLOY_ROW ? 0 : -Math.trunc(start / 2);
  // Far enough to leave the map on both sides of it.
  const reach = halfWidth + radius;
  const middle = pave({ q: column, r: start });
  for (const step of [-1, 1]) {
    let level = middle;
    for (let q = column + step; Math.abs(q) <= reach; q += step)
      level = pave({ q, r: start }, level);
  }
  const ahead = -Math.sign(start);
  let level = middle;
  let q = column;
  for (let r = start + ahead; Math.abs(r) <= radius; r += ahead) {
    // From the middle of one edge to the other takes one bend.
    if (column !== 0 && r * ahead > 0) q -= ahead;
    level = pave({ q, r }, level);
  }
  return road;
}
