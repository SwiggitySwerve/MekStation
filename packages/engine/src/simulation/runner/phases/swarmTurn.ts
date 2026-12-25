/**
 * A swarm through the simulator's turn, by the rules of a player's battle
 * (`battlearmor/swarmSession.ts`) against the runner's own log. No log is
 * built and no die drawn while nothing is attached.
 */
import type { IGameState, IMovementCapability } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  GameEventType,
  GamePhase,
  MovementType,
  type Facing,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { dislodgeFromDownedFlyers } from '@/utils/gameplay/battlearmor/swarmDislodge';
import { resolveSwarmDamage } from '@/utils/gameplay/battlearmor/swarmSession';
import {
  appendShakeOffSwarm,
  shakeOffSwarmBlockedReason,
  shakeOffSwarmMpCost,
  worthShakingOff,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';

import { applyMovementEvent } from '../SimulationRunnerState';
import {
  applyRunnerCombatLog,
  runnerCombatLog,
  type IRunnerFallContext,
} from './runnerUnitFall';
import { createGameEvent } from './utils';

type Capabilities = ReadonlyMap<string, IMovementCapability>;

/** Whether infantry jumps or flies, from its movement. */
const flier =
  (capabilities?: Capabilities) =>
  (squadId: string): boolean => {
    const capability = capabilities?.get(squadId);
    return (
      capability !== undefined &&
      (capability.jumpMP > 0 || capability.movementMode === 'vtol')
    );
  };

function withSwarms(
  state: IGameState,
  context: IRunnerFallContext,
  rule: (log: ICombatLog) => ICombatLog,
): IGameState {
  const attached = Object.values(state.units).flatMap(
    ({ id, swarmedByUnitId }) =>
      swarmedByUnitId === undefined ? [] : [id, swarmedByUnitId],
  );
  return applyRunnerCombatLog(state, context, attached, (log) =>
    rule(log).events.slice(log.events.length),
  );
}

/** What each attached squad does to its host this turn. */
export function applyRunnerSwarmDamage(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
  capabilities?: Capabilities,
): IGameState {
  return withSwarms(state, context, (log) =>
    resolveSwarmDamage(log, d6Roller, context.grid, flier(capabilities)),
  );
}

/** What the turn's moves do to swarming squads. */
export function applyRunnerSwarmsAfterMovement(
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
): IGameState {
  return withSwarms(state, context, (log) =>
    resolveSwarmsAfterMovement(log, { d6Roller, grid: context.grid }),
  );
}

/** Riders of a flyer the fire just brought down fall with it. */
export function dropRunnerRiders(
  before: Pick<ICombatLog, 'currentState' | 'events'>,
  state: IGameState,
  context: IRunnerFallContext,
  d6Roller: D6Roller,
  capabilities?: Capabilities,
): IGameState {
  const riders = Object.values(before.currentState.units).flatMap(
    ({ swarmedByUnitId }) => swarmedByUnitId ?? [],
  );
  return applyRunnerCombatLog(state, context, riders, (log) =>
    dislodgeFromDownedFlyers(
      before,
      log,
      d6Roller,
      flier(capabilities),
    ).events.slice(log.events.length),
  );
}

/**
 * A swarmed vehicle spends its move shaking the riders off, or undefined when
 * it cannot or has no reason to. In a played battle the computer also drives
 * on while it does; here it stays in its hex.
 */
export function shakeOffRunnerSwarm(
  state: IGameState,
  context: IRunnerFallContext,
  unitId: string,
  capability: IMovementCapability,
  d6Roller: D6Roller,
  capabilities?: Capabilities,
): IGameState | undefined {
  const unit = state.units[unitId];
  if (
    !unit ||
    shakeOffSwarmBlockedReason(unit, capability) !== null ||
    !worthShakingOff(runnerCombatLog(state, context), {
      unitId,
      grid: context.grid,
    })
  )
    return undefined;
  const { position } = unit;
  const move: IMovementDeclaredPayload = {
    unitId,
    from: position,
    to: position,
    facing: unit.facing as Facing,
    movementType: MovementType.Run,
    path: [position],
    shakeOffSwarm: true,
    mpUsed: shakeOffSwarmMpCost(unit, capability),
    heatGenerated: 0,
    hexesMoved: 0,
  };
  context.events.push(
    createGameEvent(
      context.gameId,
      context.events.length,
      GameEventType.MovementDeclared,
      state.turn,
      GamePhase.Movement,
      move,
      unitId,
    ),
  );
  return withSwarms(applyMovementEvent(state, unitId, move), context, (log) =>
    appendShakeOffSwarm(log, {
      unitId,
      grid: context.grid,
      squadFlies: flier(capabilities)(unit.swarmedByUnitId ?? ''),
      d6Roller,
    }),
  );
}
