/**
 * Artillery in the simulator, by the rules of a player's battle: the order and
 * the shots of `hexAttack.ts`, the blasts after all fire of the phase.
 */
import type { IGameState } from '@/types/gameplay';

import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { type D6Roller, roll2d6 } from '@/utils/gameplay/diceTypes';
import { appendHexAttack } from '@/utils/gameplay/hexAttack';
import {
  resolveHexAttacks,
  resolveLandedShells,
} from '@/utils/gameplay/hexAttackResolution';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import { chooseArtilleryOrder } from '../../ai/artilleryOrders';
import {
  applyRunnerCombatLog,
  runnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';

interface IRunnerArtilleryContext extends IRunnerFallContext {
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
}

/** Declare the unit's artillery, if it has any and a hex worth it. */
export function declareRunnerArtillery(
  state: IGameState,
  context: IRunnerArtilleryContext,
  unitId: string,
): IGameState {
  const { grid } = context;
  const weapons = context.weaponsByUnit?.get(unitId) ?? [];
  if (!grid || !weapons.some(({ id, name }) => artilleryWeapon(id, name)))
    return state;
  const side = entryAt(state.units, unitId).side;
  const known = Object.fromEntries(
    Object.entries(state.units).filter(
      ([, unit]) =>
        unit.side === side || (!unit.destroyed && !unit.hasRetreated),
    ),
  );
  const order = chooseArtilleryOrder({
    log: runnerCombatLog(state, context),
    grid,
    unitId,
    weapons,
    known,
  });
  return order
    ? applyRunnerCombatLog(state, context, unitId, (log) =>
        appendHexAttack(log, order, weapons, grid).events.slice(
          log.events.length,
        ),
      )
    : state;
}

/**
 * Roll the phase's artillery around the rest of its fire: the shots after the
 * guns, the blasts last.
 */
export function resolveRunnerArtillery(
  state: IGameState,
  context: IRunnerArtilleryContext,
  d6Roller: D6Roller,
): IGameState {
  const dice = () => roll2d6(d6Roller);
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    resolveLandedShells(
      resolveHexAttacks(log, dice, context.grid),
      log.events.length,
      dice,
      context.grid,
    ).events.slice(log.events.length),
  );
}
