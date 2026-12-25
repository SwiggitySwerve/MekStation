/**
 * Ground fire on an open bomb bay: an aircraft that dropped bombs out of its
 * bay may lose what is still in there (MegaMek 48fcb2f64
 * TWGameManager.java:18903-18976).
 */
import type {
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';

import { roll2d6, type D6Roller } from '../diceTypes';
import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { isAirborneGameUnit } from '../groundToGround';
import { getUnitOperability } from '../unitOperability';
import { bombCount, bombDamageInBay } from './bombs';
import { halvedByCase } from './criticalHits';
import { pendingExit } from './flightState';
import { appendStructureLoss } from './structureLoss';

/** The bay blows up on this much or more. */
const BAY_EXPLODES_ON = 10;

/** Whether this turn's fire from the ground hurt the aircraft. */
function wasHitFromTheGround(
  unitId: string,
  units: Readonly<Record<string, IUnitGameState>>,
  turnEvents: readonly IGameEvent[],
): boolean {
  const hurt = turnEvents.some(({ type, payload }) => {
    if (type !== GameEventType.DamageApplied) return false;
    const hit = payload as IDamageAppliedPayload;
    return hit.unitId === unitId && hit.damage > 0 && hit.phaseDamage !== 0;
  });
  // MegaMek asks for any shot from the ground, not for one that hit.
  return (
    hurt &&
    turnEvents.some(({ type, payload }) => {
      if (type !== GameEventType.AttackResolved) return false;
      const { attackerId, targetId } = payload as IAttackResolvedPayload;
      const attacker = units[attackerId];
      return targetId === unitId && attacker && !isAirborneGameUnit(attacker);
    })
  );
}

/**
 * Roll for every open bay with a bomb left in it, after the control rolls. An
 * aircraft that leaves the map this turn is gone by then, also one that comes
 * back (TWPhasePreparationManager.java:252, TWGameManager.java:18922).
 */
export function appendBombBayFires<Log extends ICombatLog>(
  log: Log,
  turnEvents: readonly IGameEvent[],
  d6Roller: D6Roller,
): Log {
  const { units, turn } = log.currentState;
  return Object.values(units).reduce((current, unit) => {
    if (
      unit.combatState?.kind !== 'aero' ||
      !getUnitOperability(unit).onField ||
      pendingExit(unit)
    )
      return current;
    const { bayBombs, flight } = unit.combatState.state;
    if (
      !flight?.bayOpened ||
      !bayBombs ||
      bombCount(bayBombs) === 0 ||
      !wasHitFromTheGround(unit.id, units, turnEvents)
    )
      return current;
    const { total } = roll2d6(d6Roller);
    const explodes = total >= BAY_EXPLODES_ON;
    const rolled = appendEvent(
      current,
      createPSRResolvedEvent({
        gameId: current.id,
        sequence: current.events.length,
        turn,
        phase: GamePhase.End,
        unitId: unit.id,
        reason: 'fire from the ground',
        reasonCode: PSRTrigger.BombBayHit,
        targetNumber: BAY_EXPLODES_ON,
        roll: total,
        modifiers: 0,
        passed: !explodes,
      }),
    );
    return explodes
      ? appendStructureLoss(
          rolled,
          unit,
          halvedByCase(bombDamageInBay(bayBombs), unit),
          d6Roller,
          true,
        )
      : rolled;
  }, log);
}
