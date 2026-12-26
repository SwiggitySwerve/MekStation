/**
 * When an enemy's air support flies home from a campaign battle, which says so
 * with the rule `ENEMY_AIR_SUPPORT`. In any other battle aircraft stay. They come
 * to help units there and hold nothing by themselves, so nobody has to hunt the
 * last fighter down. This is MekStation's own rule: MegaMek's computer only
 * withdraws a crippled aircraft, and MekHQ writes down a threshold for its air
 * support (`EnemyAirSupport.xml`, 50) that nothing reads.
 */
import {
  GameSide,
  type IGameConfig,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IAerospaceArcArmor } from './state';

import { battleUnits } from '../gameState/reinforcementState';
import { getUnitOperability } from '../unitOperability';
import { ENEMY_AIR_SUPPORT } from './airSupportId';
import { aeroState } from './flightStatus';

/** It leaves with less than this part of its armor. */
const ARMOR_TO_STAY = 0.5;

const sumOf = (armor: IAerospaceArcArmor): number =>
  Object.values(armor).reduce((sum: number, points) => sum + (points ?? 0), 0);

/**
 * Whether this aircraft has done its part: half its armor is gone, or its side
 * has no unit left on the ground that still fights, rides or is on its way.
 * False in a battle without the rule, for the player's side, and for a side that brought more aircraft than ground units: its aircraft
 * are the force and not its support.
 */
export function airSupportIsOver(
  { optionalRules }: Pick<IGameConfig, 'optionalRules'>,
  state: Pick<IGameState, 'units' | 'reinforcements' | 'passengers'>,
  unit: IUnitGameState,
): boolean {
  if (
    unit.side !== GameSide.Opponent ||
    !optionalRules.includes(ENEMY_AIR_SUPPORT)
  )
    return false;
  const aircraft = aeroState(unit);
  if (!aircraft) return false;
  const own = Object.values(battleUnits(state)).filter(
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
