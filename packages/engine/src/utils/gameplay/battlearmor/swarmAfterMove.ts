/**
 * What the move just made does to the infantry on a swarmed unit (MegaMek
 * 48fcb2f64). Every battle runs this once its movement phase is over; a
 * vehicle's shake-off order is rolled with its move (`swarmShakeOff.ts`).
 */
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GameEventType,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IPendingPSR,
  type IPSRResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import { skillsInBattle } from '../crewSeats';
import { appendEvent } from '../gameSessionEvents';
import { isBurning } from '../hexFire';
import { depthUnderSurface } from '../movement/fallDrop';
import { effectiveSessionGrid, terrainFeaturesAt } from '../sessionTerrain';
import { appendImplantReactions } from '../suicideImplants';
import { unitFallEvents } from '../unitFall';
import { getUnitOperability } from '../unitOperability';
import { swarmHostId } from './swarm';
import { appendSwarmEnd, drownSwarmer } from './swarmDislodge';
import { appendSwarmedCheck, resolveJumpShakeOff } from './swarmSession';
import { DROP_ON_SWARM_REASON } from './swarmShakeOff';

interface IAfterMove {
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/** The moves the unit declared this turn. */
function movesOf(
  { events, currentState }: ICombatLog,
  unitId: string,
): readonly IMovementDeclaredPayload[] {
  return events.flatMap((event) => {
    if (
      event.type !== GameEventType.MovementDeclared ||
      event.turn !== currentState.turn
    ) {
      return [];
    }
    const move = event.payload as IMovementDeclaredPayload;
    return move.unitId === unitId ? [move] : [];
  });
}

/**
 * Whether a roll is due for the unit's Go Prone order: it is prone, did not
 * fall on the way there, and has not rolled for that drop yet
 * (MovePathHandler.java:5088-5120).
 */
function droppedByOrder(
  { events, currentState }: ICombatLog,
  host: IUnitGameState,
): boolean {
  if (!host.prone) return false;
  let ordered = false;
  for (const { type, turn, payload } of events) {
    if (turn !== currentState.turn) continue;
    if ((payload as { unitId?: string } | undefined)?.unitId !== host.id) {
      continue;
    }
    if (type === GameEventType.MovementDeclared) {
      const { steps } = payload as IMovementDeclaredPayload;
      if (steps?.some(({ kind }) => kind === 'goProne')) ordered = true;
    } else if (
      type === GameEventType.UnitFell ||
      (type === GameEventType.PSRResolved &&
        (payload as IPSRResolvedPayload).reason === DROP_ON_SWARM_REASON)
    ) {
      ordered = false;
    }
  }
  return ordered;
}

/**
 * A swarmed 'Mech that drops prone rolls its piloting skill with its hex's
 * modifier. On a success it falls on the infantry; on a failure it is prone
 * and they hold on (MovePathHandler.java:5096-5120, Entity.java:9680-9693,
 * TWGameManager.java:9257-9292).
 */
function dropOnSwarmer<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  squadId: string,
  { d6Roller, grid }: IAfterMove,
): Log {
  const { piloting } = skillsInBattle(log, unit.id);
  if (piloting === undefined) return log;
  const check: IPendingPSR = {
    entityId: unit.id,
    reason: DROP_ON_SWARM_REASON,
    additionalModifier: 0,
    triggerSource: squadId,
  };
  const rolled = appendSwarmedCheck(log, unit, piloting, check, {
    d6Roller,
    grid: effectiveSessionGrid(log, grid),
  });
  if (!rolled.passed) return rolled.log;
  return unitFallEvents(rolled.log, {
    unitId: unit.id,
    pilotingTarget: rolled.targetNumber,
    d6Roller,
    grid,
    reason: check.reason,
  }).reduce<Log>(appendEvent, rolled.log);
}

/**
 * The roll of a host that has just dropped prone by order, for each squad on
 * it. A move a mine broke off makes it at once, before the host's next order.
 */
export function resolveDropOnSwarmers<Log extends ICombatLog>(
  log: Log,
  hostId: string,
  input: IAfterMove,
): Log {
  let current = log;
  for (const { id: squadId } of Object.values(log.currentState.units)) {
    const squad = current.currentState.units[squadId];
    const host = current.currentState.units[hostId];
    if (!squad || !host || swarmHostId(squad) !== hostId) continue;
    if (droppedByOrder(current, host)) {
      current = dropOnSwarmer(current, host, squadId, input);
    }
  }
  return current;
}

/**
 * Whether the move took the unit into water over a standing 'Mech's head: any
 * hex it walked into, or the one a jump ended in
 * (MovePathHandler.java:1613-1628, 4132-4150).
 */
function wentUnder(
  unit: IUnitGameState,
  moves: readonly IMovementDeclaredPayload[],
  board: IHexGrid,
): boolean {
  if (unit.combatState?.kind === 'vehicle') return false;
  const entered = moves.flatMap(
    ({ path, to, movementType }): readonly IHexCoordinate[] =>
      movementType === MovementType.Jump || !path ? [to] : path.slice(1),
  );
  return entered.some((hex) => depthUnderSurface(board, hex) > 1);
}

/** Resolve everything the turn's moves do to swarming infantry. */
export function resolveSwarmsAfterMovement<Log extends ICombatLog>(
  session: Log,
  input: IAfterMove,
): Log {
  let current = resolveJumpShakeOff(session, input);
  const board = effectiveSessionGrid(session, input.grid);
  for (const { id: squadId } of Object.values(session.currentState.units)) {
    const squad = current.currentState.units[squadId];
    const hostId = swarmHostId(squad);
    const host = hostId && current.currentState.units[hostId];
    if (!squad || !host || !getUnitOperability(host).onField) continue;
    const moves = movesOf(current, host.id);
    const platoon = squad.combatState?.kind === 'platoon';
    // Only platoons drown on their host (TWGameManager.java:8786-8805).
    if (platoon && board && wentUnder(host, moves, board)) {
      current = drownSwarmer(current, squadId);
      continue;
    }
    current = resolveDropOnSwarmers(current, host.id, input);
    // MovePathHandler.java:2028-2045: battle armor stays on in a fire.
    if (
      platoon &&
      swarmHostId(current.currentState.units[squadId]) !== undefined &&
      isBurning(terrainFeaturesAt(board, host.position))
    ) {
      current = appendSwarmEnd(current, squadId, 'host_in_fire');
    }
  }
  return appendImplantReactions(
    current,
    current.events.slice(session.events.length),
    input,
  );
}
