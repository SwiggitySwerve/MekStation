import {
  GameEventType,
  GamePhase,
  type IAttackLockedPayload,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IRetreatTriggeredPayload,
  type IUnitEjectedPayload,
  type IUnitRetreatedPayload,
  type PhysicalAttackEventType,
} from '@/types/gameplay';

import { createEventBase } from './base';

export function createPhysicalAttackLockedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
): IGameEvent {
  const payload: IAttackLockedPayload = { unitId };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.PhysicalAttackLocked,
      turn,
      GamePhase.PhysicalAttack,
      unitId,
    ),
    payload,
  };
}

export function createPhysicalAttackDeclaredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  attackerId: string,
  targetId: string,
  attackType: PhysicalAttackEventType,
  toHitNumber: number,
  limb?: IPhysicalAttackDeclaredPayload['limb'],
  hitTable?: IPhysicalAttackDeclaredPayload['hitTable'],
  twoHandedZweihander?: boolean,
  selectedINarcPod?: IPhysicalAttackDeclaredPayload['selectedINarcPod'],
  blockerStepOutDecision?: IPhysicalAttackDeclaredPayload['blockerStepOutDecision'],
  /** The melee phase when left out. */
  phase?: GamePhase,
): IGameEvent {
  const payload: IPhysicalAttackDeclaredPayload = {
    attackerId,
    targetId,
    attackType,
    toHitNumber,
    limb,
    ...(hitTable ? { hitTable } : {}),
    ...(twoHandedZweihander === true ? { twoHandedZweihander } : {}),
    ...(selectedINarcPod !== undefined ? { selectedINarcPod } : {}),
    ...(blockerStepOutDecision !== undefined ? { blockerStepOutDecision } : {}),
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.PhysicalAttackDeclared,
      turn,
      phase ?? GamePhase.PhysicalAttack,
      attackerId,
    ),
    payload,
  };
}

/**
 * A resolved physical attack. A refused attack is recorded as a miss whose
 * `location` is the reason code.
 */
interface ICreatePhysicalAttackResolvedEventInput extends Omit<
  IPhysicalAttackResolvedPayload,
  'rolls'
> {
  readonly gameId: string;
  readonly sequence: number;
  readonly turn: number;
  /** The melee phase when left out. */
  readonly phase?: GamePhase;
}

type PositionalResolvedArgs = [
  gameId: string,
  sequence: number,
  turn: number,
  attackerId: string,
  targetId: string,
  attackType: PhysicalAttackEventType,
  roll: number,
  toHitNumber: number,
  hit: boolean,
  damage?: number,
  location?: string,
  clusters?: IPhysicalAttackResolvedPayload['clusters'],
  displacements?: IPhysicalAttackResolvedPayload['displacements'],
  automaticHit?: boolean,
  automaticHitReason?: string,
  selectedINarcPod?: IPhysicalAttackResolvedPayload['selectedINarcPod'],
  fallsOnUnits?: IPhysicalAttackResolvedPayload['fallsOnUnits'],
  phase?: GamePhase,
];

function fromPositionalArgs([
  gameId,
  sequence,
  turn,
  attackerId,
  targetId,
  attackType,
  roll,
  toHitNumber,
  hit,
  damage,
  location,
  clusters,
  displacements,
  automaticHit,
  automaticHitReason,
  selectedINarcPod,
  fallsOnUnits,
  phase,
]: PositionalResolvedArgs): ICreatePhysicalAttackResolvedEventInput {
  return {
    gameId,
    sequence,
    turn,
    attackerId,
    targetId,
    attackType,
    roll,
    toHitNumber,
    hit,
    damage,
    location,
    clusters,
    displacements,
    automaticHit,
    automaticHitReason,
    selectedINarcPod,
    fallsOnUnits,
    phase,
  };
}

export function createPhysicalAttackResolvedEvent(
  ...args:
    | [input: ICreatePhysicalAttackResolvedEventInput]
    | PositionalResolvedArgs
): IGameEvent {
  const eventInput = args.length === 1 ? args[0] : fromPositionalArgs(args);
  const payload: IPhysicalAttackResolvedPayload = {
    attackerId: eventInput.attackerId,
    targetId: eventInput.targetId,
    attackType: eventInput.attackType,
    roll: eventInput.roll,
    toHitNumber: eventInput.toHitNumber,
    hit: eventInput.hit,
    damage: eventInput.damage,
    location: eventInput.location,
    clusters: eventInput.clusters,
    displacements: eventInput.displacements,
    automaticHit: eventInput.automaticHit,
    automaticHitReason: eventInput.automaticHitReason,
    selectedINarcPod: eventInput.selectedINarcPod,
    ...(eventInput.fallsOnUnits
      ? { fallsOnUnits: eventInput.fallsOnUnits }
      : {}),
    ...(eventInput.chainWhipGrapple
      ? { chainWhipGrapple: eventInput.chainWhipGrapple }
      : {}),
    ...(eventInput.foundClub ? { foundClub: eventInput.foundClub } : {}),
    ...(eventInput.clubLost ? { clubLost: eventInput.clubLost } : {}),
  };
  return {
    ...createEventBase(
      eventInput.gameId,
      eventInput.sequence,
      GameEventType.PhysicalAttackResolved,
      eventInput.turn,
      eventInput.phase ?? GamePhase.PhysicalAttack,
      eventInput.attackerId,
    ),
    payload,
  };
}

/**
 * A unit starts withdrawing. `edge` is concrete (`resolveEdge` resolves
 * `'nearest'` upstream); `phase` is the phase at the time of the trigger.
 */
export function createRetreatTriggeredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
  reason: IRetreatTriggeredPayload['reason'],
): IGameEvent {
  const payload: IRetreatTriggeredPayload = {
    unitId,
    edge,
    reason,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.RetreatTriggered,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

/**
 * A unit leaves the map over `retreatEdge`, or is carried off over it by
 * `capturedBy`.
 */
export function createUnitRetreatedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  retreatEdge: 'north' | 'south' | 'east' | 'west',
  capturedBy?: string,
): IGameEvent {
  const payload: IUnitRetreatedPayload = {
    unitId,
    retreatEdge,
    turn,
    ...(capturedBy !== undefined ? { capturedBy } : {}),
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.UnitRetreated,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}

export function createUnitEjectedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  unitId: string,
  reason: IUnitEjectedPayload['reason'],
  roll: Omit<IUnitEjectedPayload, 'unitId' | 'turn' | 'reason'> = {},
): IGameEvent {
  const payload: IUnitEjectedPayload = { unitId, turn, reason, ...roll };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.UnitEjected,
      turn,
      phase,
      unitId,
    ),
    payload,
  };
}
