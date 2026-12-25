import type { IPSRTriggerTarget } from '@/types/gameplay/GameSessionStateTypes';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IAttackResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitDestroyedPayload,
  type ReplaySource,
} from '@/types/gameplay';
import { deriveSide } from '@/utils/gameplay/gameEvents/base';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import type { SeededRandom } from '../../core/SeededRandom';

export function createD6Roller(random: SeededRandom): D6Roller {
  return () => Math.floor(random.next() * 6) + 1;
}

/**
 * Zero every unit's `damageThisPhase` as a phase begins. MegaMek 48fcb2f64
 * `TWGameManager.resetEntityPhase` does this at the start of every phase
 * (TWGameManager.java:1572-1573), and the 20+ damage PSR reads it per phase
 * (:17850-17856). The reducer does it on every `PhaseChanged`. Only a unit that
 * carries a non-zero value is rewritten, so a unit that never took damage keeps
 * its serialized shape.
 */
export function resetPhaseDamage(state: IGameState): IGameState {
  let units = state.units;
  for (const [id, unit] of Object.entries(state.units)) {
    if ((unit.damageThisPhase ?? 0) === 0) continue;
    if (units === state.units) units = { ...units };
    units[id] = { ...unit, damageThisPhase: 0 };
  }
  return units === state.units ? state : { ...state, units };
}

export interface ICreateGameEventInput {
  readonly gameId: string;
  readonly sequence: number;
  readonly type: GameEventType;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly payload: IGameEvent['payload'];
  readonly actorId?: string;
  readonly replaySource?: ReplaySource;
}

type LegacyCreateGameEventArgs = readonly [
  gameId: string,
  sequence: number,
  type: GameEventType,
  turn: number,
  phase: GamePhase,
  payload: IGameEvent['payload'],
  actorId?: string,
  replaySource?: ReplaySource,
];

type CreateGameEventArgs =
  | readonly [input: ICreateGameEventInput]
  | LegacyCreateGameEventArgs;

function normalizeCreateGameEventInput(
  args: CreateGameEventArgs,
): ICreateGameEventInput {
  if (args.length === 1) {
    return args[0];
  }

  const [gameId, sequence, type, turn, phase, payload, actorId, replaySource] =
    args;
  return {
    gameId,
    sequence,
    type,
    turn,
    phase,
    payload,
    ...(actorId !== undefined ? { actorId } : {}),
    ...(replaySource !== undefined ? { replaySource } : {}),
  };
}

/**
 * Single chokepoint for emitting `IGameEvent` records. Per add-replay-library
 * (game-event-system delta — Event Envelope Replay Source Discriminator):
 * accepts an optional `replaySource` that flows onto the envelope so
 * consumers (replay viewer, library page, backfill scan) can route events
 * by origin without filename archaeology.
 *
 * `replaySource` is optional for back-compat: callers from legacy code
 * paths that haven't been threaded yet pass nothing, the field is omitted,
 * and consumers fall back to inferring from filesystem location.
 */
export function createGameEvent(...args: CreateGameEventArgs): IGameEvent {
  const {
    gameId,
    sequence,
    type,
    turn,
    phase,
    payload,
    actorId,
    replaySource,
  } = normalizeCreateGameEventInput(args);
  const side = deriveSide(actorId);
  return {
    id: `${gameId}-evt-${sequence}`,
    gameId,
    sequence,
    timestamp: new Date().toISOString(),
    type,
    turn,
    phase,
    payload,
    ...(actorId !== undefined ? { actorId } : {}),
    ...(side !== undefined ? { side } : {}),
    ...(replaySource !== undefined ? { replaySource } : {}),
  };
}

export interface IAppendUnitDestroyedEventInput {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly unitId: string;
  readonly cause: IUnitDestroyedPayload['cause'];
  readonly actorId?: string;
  readonly killerUnitId?: string;
}

export function appendUnitDestroyedEvent(
  options: IAppendUnitDestroyedEventInput,
): void {
  const payload: IUnitDestroyedPayload = {
    unitId: options.unitId,
    cause: options.cause,
    ...(options.killerUnitId !== undefined
      ? { killerUnitId: options.killerUnitId }
      : {}),
  };
  options.events.push(
    createGameEvent({
      gameId: options.gameId,
      sequence: options.events.length,
      type: GameEventType.UnitDestroyed,
      turn: options.turn,
      phase: options.phase,
      payload,
      ...(options.actorId !== undefined ? { actorId: options.actorId } : {}),
    }),
  );
}

export type IAppendPsrTriggeredEventInput = IPSRTriggerTarget & {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly unitId: string;
  readonly reason: IPSRTriggeredPayload['reason'];
  readonly additionalModifier: IPSRTriggeredPayload['additionalModifier'];
  readonly triggerSource: IPSRTriggeredPayload['triggerSource'];
  readonly actorId?: string;
  readonly basePilotingSkill?: IPSRTriggeredPayload['basePilotingSkill'];
  readonly reasonCode?: IPSRTriggeredPayload['reasonCode'];
};

export function appendPsrTriggeredEvent(
  options: IAppendPsrTriggeredEventInput,
): void {
  const payload: IPSRTriggeredPayload = {
    unitId: options.unitId,
    reason: options.reason,
    additionalModifier: options.additionalModifier,
    triggerSource: options.triggerSource,
    ...(options.basePilotingSkill !== undefined
      ? { basePilotingSkill: options.basePilotingSkill }
      : {}),
    ...projectPsrTriggerTarget(options),
    ...(options.reasonCode !== undefined
      ? { reasonCode: options.reasonCode }
      : {}),
  };

  options.events.push(
    createGameEvent({
      gameId: options.gameId,
      sequence: options.events.length,
      type: GameEventType.PSRTriggered,
      turn: options.turn,
      phase: options.phase,
      payload,
      ...(options.actorId !== undefined ? { actorId: options.actorId } : {}),
    }),
  );
}

export interface IAppendAttackResolvedEventInput {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly payload: IAttackResolvedPayload;
  readonly actorId?: string;
}

export function appendAttackResolvedEvent(
  options: IAppendAttackResolvedEventInput,
): void {
  options.events.push(
    createGameEvent({
      gameId: options.gameId,
      sequence: options.events.length,
      type: GameEventType.AttackResolved,
      turn: options.turn,
      phase: GamePhase.WeaponAttack,
      payload: options.payload,
      ...(options.actorId !== undefined ? { actorId: options.actorId } : {}),
    }),
  );
}

export function createRunnerTurnStartedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  sweptINarcPods: readonly string[] = [],
): IGameEvent {
  return createGameEvent(
    gameId,
    sequence,
    GameEventType.TurnStarted,
    turn,
    GamePhase.Initiative,
    {
      _type: 'turn_started' as const,
      ...(sweptINarcPods.length ? { sweptINarcPods } : {}),
    },
  );
}
