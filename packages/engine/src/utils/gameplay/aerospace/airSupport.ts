/**
 * When the computer's aircraft fly home from a battle on the ground. They come
 * to help units there and hold nothing by themselves, so nobody has to hunt the
 * last fighter down. This is MekStation's own rule: MegaMek's computer only
 * withdraws a crippled aircraft, and MekHQ writes down a threshold for its air
 * support (`EnemyAirSupport.xml`, 50) that nothing reads.
 */
import type { IGameState, IUnitGameState } from '@/types/gameplay';

import type { IAerospaceArcArmor } from './state';

import { unitsAndReinforcements } from '../gameState/reinforcementState';
import { getUnitOperability } from '../unitOperability';
import { aeroState } from './flightStatus';

/** It leaves with less than this part of its armor. */
const ARMOR_TO_STAY = 0.5;

const sumOf = (armor: IAerospaceArcArmor): number =>
  Object.values(armor).reduce((sum: number, points) => sum + (points ?? 0), 0);

/**
 * Whether this aircraft has done its part: half its armor is gone, or its side
 * has no unit left on the ground that still fights or is on its way. False for
 * a side that brought more aircraft than ground units: its aircraft are the
 * force and not its support.
 */
export function airSupportIsOver(
  state: Pick<IGameState, 'units' | 'reinforcements'>,
  unit: IUnitGameState,
): boolean {
  const aircraft = aeroState(unit);
  if (!aircraft) return false;
  const own = Object.values(unitsAndReinforcements(state)).filter(
    ({ side }) => side === unit.side,
  );
  const ground = own.filter((each) => !aeroState(each));
  if (ground.length < own.length - ground.length) return false;
  return (
    sumOf(aircraft.armorByArc) <
      ARMOR_TO_STAY * sumOf(aircraft.armorByArcMax) ||
    !ground.some(
      (each) =>
        getUnitOperability(each).onField &&
        !each.isWithdrawing &&
        !each.isRetreating,
    )
  );
}
