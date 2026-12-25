import type {
  PhysicalAttackINarcPodSelection,
  IPhysicalAttackResult,
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import {
  GameEventType,
  GamePhase,
  type IFallOnUnit,
  type IGameEvent,
  type IGameState,
  type IPhysicalDisplacement,
  type IPhysicalAttackResolvedPayload,
  type IPhysicalDominoStepOutDecisionPayload,
} from '@/types/gameplay';
import { clearAttackLinks } from '@/utils/gameplay/attackLinks';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents';
import { applyEvent } from '@/utils/gameplay/gameState';

import { appendUnitDestroyedEvent, createGameEvent } from './utils';

export function emitPhysicalAttackDeclaredEvent(options: {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly limb?: PhysicalAttackLimb;
  readonly toHitNumber: number;
  readonly twoHandedZweihander?: boolean;
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
  readonly blockerStepOutDecision?: IPhysicalDominoStepOutDecisionPayload;
}): void {
  const {
    attackType,
    attackerId,
    blockerStepOutDecision,
    events,
    gameId,
    limb,
    selectedINarcPod,
    targetId,
    toHitNumber,
    turn,
    twoHandedZweihander,
  } = options;
  // resolvePhysicalAttack uses Infinity for a refused attempt. Only the
  // resolution can encode this sentinel (JSON null) and the refusal reason.
  // A declaration would also put the attacker into Planning during playback.
  if (toHitNumber === Infinity) return;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.PhysicalAttackDeclared,
      turn,
      GamePhase.PhysicalAttack,
      {
        attackerId,
        targetId,
        attackType,
        ...(limb !== undefined ? { limb } : {}),
        toHitNumber,
        ...(twoHandedZweihander === true ? { twoHandedZweihander } : {}),
        ...(selectedINarcPod !== undefined ? { selectedINarcPod } : {}),
        ...(blockerStepOutDecision !== undefined
          ? { blockerStepOutDecision }
          : {}),
      },
      attackerId,
    ),
  );
}

export function emitPhysicalAttackResolvedEvent(options: {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly result: IPhysicalAttackResult;
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly fallsOnUnits: readonly IFallOnUnit[];
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
}): void {
  const {
    attackType,
    attackerId,
    displacements,
    fallsOnUnits,
    events,
    gameId,
    result,
    selectedINarcPod,
    targetId,
    turn,
  } = options;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.PhysicalAttackResolved,
      turn,
      GamePhase.PhysicalAttack,
      {
        attackerId,
        targetId,
        attackType,
        toHitNumber: result.toHitNumber,
        hit: result.hit,
        damage: result.targetDamage,
        location: result.hit
          ? result.hitLocation
          : result.restrictionReasonCode,
        roll: result.roll,
        displacements: displacements.length > 0 ? displacements : undefined,
        ...(fallsOnUnits.length > 0 ? { fallsOnUnits } : {}),
        automaticHit: result.automaticHit,
        automaticHitReason: result.automaticHitReason,
        ...(selectedINarcPod !== undefined ? { selectedINarcPod } : {}),
      },
      attackerId,
    ),
  );
}

/** Record a chain whip's grapple or keep roll, and fold it into the state. */
export function emitChainWhipRoll(
  events: IGameEvent[],
  gameId: string,
  state: IGameState,
  payload: IPhysicalAttackResolvedPayload,
): IGameState {
  const event = createPhysicalAttackResolvedEvent({
    gameId,
    sequence: events.length,
    turn: state.turn,
    ...payload,
  });
  events.push(event);
  return applyEvent(state, event);
}

function markUnitDestroyed(state: IGameState, unitId: string): IGameState {
  const unit = state.units[unitId];
  if (!unit || unit.destroyed) return state;

  return clearAttackLinks(
    {
      ...state,
      units: {
        ...state.units,
        [unitId]: {
          ...unit,
          destroyed: true,
        },
      },
    },
    unitId,
  );
}

export function applyImpossibleDisplacementDestruction(options: {
  readonly state: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly destroyedUnitId?: string;
  readonly attackerId: string;
  readonly targetId: string;
}): IGameState {
  const { attackerId, destroyedUnitId, events, gameId, state, targetId, turn } =
    options;
  if (destroyedUnitId === undefined) {
    return state;
  }

  const destroyedUnit = state.units[destroyedUnitId];
  if (!destroyedUnit || destroyedUnit.destroyed) {
    return state;
  }

  const killerUnitId = destroyedUnitId === targetId ? attackerId : undefined;
  appendUnitDestroyedEvent({
    events,
    gameId,
    turn,
    phase: GamePhase.PhysicalAttack,
    unitId: destroyedUnitId,
    cause: 'impossible_displacement',
    actorId: killerUnitId ?? destroyedUnitId,
    ...(killerUnitId !== undefined ? { killerUnitId } : {}),
  });

  return markUnitDestroyed(state, destroyedUnitId);
}
