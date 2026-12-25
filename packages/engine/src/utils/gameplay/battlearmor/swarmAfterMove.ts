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
  type IUnitGameState,
} from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { isBurning } from '../hexFire';
import { depthUnderSurface } from '../movement/fallDrop';
import {
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from '../movement/terrainFeatureQueries';
import { effectiveSessionGrid, terrainFeaturesAt } from '../sessionTerrain';
import { appendImplantReactions } from '../suicideImplants';
import { pilotingTargetFor, unitFallEvents } from '../unitFall';
import { getUnitOperability } from '../unitOperability';
import { swarmHostId } from './swarm';
import { appendSwarmEnd, drownSwarmer } from './swarmDislodge';
import { resolveJumpShakeOff } from './swarmSession';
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
  const piloting =
    log.units?.find(({ id }) => id === unit.id)?.piloting ?? unit.piloting;
  if (piloting === undefined) return log;
  const board = effectiveSessionGrid(log, grid);
  const check: IPendingPSR = {
    entityId: unit.id,
    reason: DROP_ON_SWARM_REASON,
    additionalModifier: board
      ? terrainPilotingModifier(
          terrainFeaturesFromTag(terrainAt(board, unit.position)),
          unit.abilities,
        )
      : 0,
    triggerSource: squadId,
  };
  const targetNumber = pilotingTargetFor(
    unit,
    piloting,
    check,
    log.config.optionalRules,
  );
  const roll = d6Roller() + d6Roller();
  const passed = roll >= targetNumber;
  const { turn, phase } = log.currentState;
  const rolled = appendEvent(
    log,
    createPSRResolvedEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn,
      phase,
      unitId: unit.id,
      targetNumber,
      roll,
      modifiers: targetNumber - piloting,
      passed,
      reason: check.reason,
    }),
  );
  if (!passed) return rolled;
  return unitFallEvents(rolled, {
    unitId: unit.id,
    pilotingTarget: targetNumber,
    d6Roller,
    grid,
    reason: check.reason,
  }).reduce<Log>(appendEvent, rolled);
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
    if (
      moves.some(({ steps }) => steps?.some(({ kind }) => kind === 'goProne'))
    ) {
      current = dropOnSwarmer(current, host, squadId, input);
    }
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
