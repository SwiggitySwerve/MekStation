import type { IPSRTriggerTarget } from '@/types/gameplay/GameSessionStateTypes';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameState,
  type IAttackResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';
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

/**
 * Per `denormalize-event-envelope-and-close-emission-contract-gaps`
 * (game-event-system delta — Event Envelope Side Denormalization): derive
 * the `side` field from the `actorId` prefix using the same lookup the
 * runner already uses for its `player-N` / `opponent-N` unit ids. This is
 * the canonical chokepoint — `createGameEvent` is the single emission
 * builder used by every runner phase, so populating `side` here means
 * every event lands on the wire with side already denormalized.
 *
 * Returns `undefined` for ids that don't match either prefix (system
 * events with no actor, or test fixtures with synthetic ids); the
 * envelope omits the field in that case so consumers can fall back to
 * `sideFromUnitId` (`../../core/sideFromActor`) if they need to derive it from
 * `payload.unitId` instead.
 */
function deriveSide(actorId: string | undefined): GameSide | undefined {
  if (!actorId) return undefined;
  if (actorId.startsWith('player-')) return GameSide.Player;
  if (actorId.startsWith('opponent-')) return GameSide.Opponent;
  return undefined;
}

/**
 * Single chokepoint for emitting `IGameEvent` records: builds the envelope id
 * from the game id and sequence, stamps the time, and adds `actorId` and the
 * derived `side` only when they are defined. `SimulationRunner` adds
 * `replaySource` to its events after a run.
 */
export function createGameEvent(
  gameId: string,
  sequence: number,
  type: GameEventType,
  turn: number,
  phase: GamePhase,
  payload: IGameEvent['payload'],
  actorId?: string,
): IGameEvent {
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
    createGameEvent(
      options.gameId,
      options.events.length,
      GameEventType.UnitDestroyed,
      options.turn,
      options.phase,
      payload,
      options.actorId,
    ),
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
    createGameEvent(
      options.gameId,
      options.events.length,
      GameEventType.PSRTriggered,
      options.turn,
      options.phase,
      payload,
      options.actorId,
    ),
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
    createGameEvent(
      options.gameId,
      options.events.length,
      GameEventType.AttackResolved,
      options.turn,
      GamePhase.WeaponAttack,
      options.payload,
      options.actorId,
    ),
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
