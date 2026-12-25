import type { IGameState } from '@/types/gameplay';

/**
 * Artillery and bombs in the simulator, by the rules of a player's battle: the
 * order and the shots of `hexAttack.ts` and `bombAttack.ts`, the blasts after
 * all fire of the phase.
 */
import { chooseAIBombing } from '@/engine/aiBombing';
import { sparedBy } from '@/engine/aiHonor';
import { carriedBombs } from '@/utils/gameplay/aerospace/bombs';
import {
  bringsSupport,
  mayOrderArtillery,
} from '@/utils/gameplay/artillery/artillerySupport';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { incomingShells } from '@/utils/gameplay/artilleryFlight';
import { appendBombing } from '@/utils/gameplay/bombAttack';
import { type D6Roller, roll2d6 } from '@/utils/gameplay/diceTypes';
import { appendHexAttack } from '@/utils/gameplay/hexAttack';
import {
  resolveHexAttacks,
  resolveIncomingArtillery,
  resolveLandedShells,
} from '@/utils/gameplay/hexAttackResolution';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';

import { chooseArtilleryOrder } from '../../ai/artilleryOrders';
import {
  applyRunnerCombatLog,
  runnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';
import { createD6Roller } from './utils';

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
  // Most battles have no artillery at all: ask before copying the log.
  if (
    !grid ||
    (!weapons.some(({ id, name }) => artilleryWeapon(id, name)) &&
      !bringsSupport(context.optionalRules))
  )
    return state;
  const log = runnerCombatLog(state, context);
  if (!mayOrderArtillery(log, unitId, weapons)) return state;
  const side = entryAt(state.units, unitId).side;
  const spared = sparedBy(log, side);
  const known = Object.fromEntries(
    Object.entries(state.units).filter(
      ([id, unit]) =>
        unit.side === side ||
        (!unit.destroyed && !unit.hasRetreated && !spared.has(id)),
    ),
  );
  const order = chooseArtilleryOrder({
    log,
    grid,
    unitId,
    weapons,
    weaponsByUnit: context.weaponsByUnit,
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
 * Declare the aircraft's bombing run, if one is worth it. The simulator has no
 * fog, so its pilot sees everyone. The state itself for no run.
 */
export function declareRunnerBombing(
  state: IGameState,
  context: IRunnerFallContext,
  unitId: string,
): IGameState {
  // Hardly any battle has bombs: ask before copying the log.
  if (!carriedBombs(state.units[unitId])) return state;
  const order = chooseAIBombing(
    runnerCombatLog(state, context),
    unitId,
    state.units,
  );
  return order
    ? applyRunnerCombatLog(state, context, unitId, (log) =>
        appendBombing(log, order).events.slice(log.events.length),
      )
    : state;
}

/**
 * Artillery of earlier turns comes down after movement. The state itself when
 * no shell is due.
 */
export function landRunnerArtillery(
  state: IGameState,
  context: IRunnerArtilleryContext,
  random: SeededRandom,
): IGameState {
  const due = incomingShells(context.events).some(
    ({ landsTurn }) => landsTurn <= state.turn,
  );
  if (!due) return state;
  const d6Roller = createD6Roller(random);
  return applyRunnerCombatLog(state, context, Object.keys(state.units), (log) =>
    resolveIncomingArtillery(
      log,
      () => () => roll2d6(d6Roller),
      context.grid,
    ).events.slice(log.events.length),
  );
}

/**
 * Roll the phase's artillery and bombs around the rest of its fire: the shots
 * after the guns, the blasts last.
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
