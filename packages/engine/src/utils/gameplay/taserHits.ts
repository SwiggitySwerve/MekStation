import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

/**
 * Records what a taser hit or a frenzy with Electric Discharge armor does
 * (`tasers.ts` has the numbers). MegaMek 48fcb2f64: MekTaserHandler.java,
 * BATaserHandler.java, TWGameManager.java:13292-13370.
 */
import {
  GameEventType,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IHexGrid,
  type IUnitShockedPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { hitTrooper } from './battlearmor/swarmDislodge';
import { absorbsWholeBlow } from './buildingShelter';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { rollTrooper } from './gameSessionSmallUnitResolution';
import { roll2d6 } from './hitLocation';
import {
  livingTrooperLocations,
  trooperIndexOf,
} from './infantry/smallUnitLocations';
import {
  DISCHARGE_MODIFIER,
  FEEDBACK_SAFE_ON,
  FEEDBACK_TURNS,
  shockResult,
  strikesWithDischarge,
  taserKind,
} from './tasers';

interface IStrike {
  readonly attackerId: string;
  readonly targetId: string;
}

/** What a taser hit rolled, before its damage lands. */
export interface ITaserHit extends IStrike {
  /** The hit takes a trooper instead of doing its damage. */
  readonly takesTrooper: boolean;
  readonly shocks: readonly IUnitShockedPayload[];
}

function tonnageOf(log: ICombatLog, unitId: string): number {
  return (
    log.currentState.units[unitId]?.tonnage ??
    log.units?.find(({ id }) => id === unitId)?.tonnage ??
    0
  );
}

/**
 * Roll for a taser that hit: what it does to the target and, for the taser of a
 * squad, whether the shock comes back to the trooper who fired it. Undefined,
 * without a die, for any other weapon.
 */
export function rollTaserHit(
  log: ICombatLog,
  shot: IStrike & { readonly weaponId: string; readonly weaponName?: string },
  d6Roller: D6Roller,
): ITaserHit | undefined {
  const source = taserKind(shot.weaponId, shot.weaponName);
  if (!source) return undefined;
  const { attackerId, targetId, weaponId } = shot;
  const { units } = log.currentState;
  const { total: roll } = roll2d6(d6Roller);
  const result = shockResult(
    source,
    entryAt(units, targetId),
    tonnageOf(log, targetId),
    roll,
  );
  const shocks: IUnitShockedPayload[] = [
    { unitId: targetId, sourceUnitId: attackerId, source, roll, ...result },
  ];
  if (source === 'battle-armor-taser') {
    const { total: feedback } = roll2d6(d6Roller);
    const own = { unitId: attackerId, sourceUnitId: attackerId, source };
    shocks.push(
      feedback >= FEEDBACK_SAFE_ON
        ? { ...own, roll: feedback, effect: 'feedback', turns: FEEDBACK_TURNS }
        : {
            ...own,
            roll: feedback,
            effect: 'trooper-lost',
            location:
              units[attackerId]?.smallUnitWeaponsById?.[weaponId]?.trooper,
          },
    );
  }
  return {
    attackerId,
    targetId,
    takesTrooper: result.effect === 'trooper-lost',
    shocks,
  };
}

/** One shock, and the trooper it kills whatever his armor. */
function appendShock<Log extends ICombatLog>(
  log: Log,
  shock: IUnitShockedPayload,
  d6Roller: D6Roller,
): Log {
  const unit = log.currentState.units[shock.unitId];
  if (!unit || unit.destroyed) return log;
  const { turn, phase } = log.currentState;
  const alive = livingTrooperLocations(unit.structure).map(
    ([location]) => location,
  );
  const lost = shock.effect === 'trooper-lost';
  if (lost && alive.length === 0) return log;
  const location = !lost
    ? undefined
    : shock.location !== undefined && alive.includes(shock.location)
      ? shock.location
      : rollTrooper(alive, d6Roller);
  const { location: _struck, ...rest } = shock;
  const shocked = appendEvent(log, {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.UnitShocked,
      turn,
      phase,
      shock.unitId,
    ),
    payload: { ...rest, ...(location !== undefined && { location }) },
  });
  return location === undefined
    ? shocked
    : hitTrooper(
        shocked,
        shock.unitId,
        location,
        (unit.armor[location] ?? 0) + 1,
      );
}

/**
 * The log with the hit's shocks after its damage. `resolved` is the shot's
 * AttackResolved: the trooper it struck is the one a taser takes.
 */
export function appendTaserShocks<Log extends ICombatLog>(
  log: Log,
  { shocks, takesTrooper, targetId }: ITaserHit,
  resolved: IGameEvent | undefined,
  d6Roller: D6Roller,
): Log {
  const location = (resolved?.payload as IAttackResolvedPayload | undefined)
    ?.location;
  return shocks.reduce(
    (current, shock) =>
      appendShock(
        current,
        takesTrooper &&
          shock.unitId === targetId &&
          location !== undefined &&
          trooperIndexOf(location) !== undefined
          ? { ...shock, location }
          : shock,
        d6Roller,
      ),
    log,
  );
}

/**
 * The shock of a frenzy that hit. MegaMek kills a trooper of the ProtoMech's
 * side here (`criticalEntity(ae, …)`, :13310) though its report names the
 * target; the target's trooper is the one lost in this game. A blow of which a
 * building lets nothing through shocks nobody (:13271).
 */
export function appendDischarge<Log extends ICombatLog>(
  log: Log,
  { attackerId, targetId, damage }: IStrike & { readonly damage: number },
  grid: IHexGrid | undefined,
  d6Roller: D6Roller,
): Log {
  const { units } = log.currentState;
  const target = units[targetId];
  if (
    !strikesWithDischarge(entryAt(units, attackerId)) ||
    !target ||
    absorbsWholeBlow(log, grid, { targetId, physicalAttack: 'frenzy', damage })
  )
    return log;
  const source = 'discharge-armor';
  const { total: roll } = roll2d6(d6Roller);
  return appendShock(
    log,
    {
      unitId: targetId,
      sourceUnitId: attackerId,
      source,
      roll,
      modifier: DISCHARGE_MODIFIER,
      ...shockResult(
        source,
        target,
        tonnageOf(log, targetId),
        roll + DISCHARGE_MODIFIER,
      ),
    },
    d6Roller,
  );
}
