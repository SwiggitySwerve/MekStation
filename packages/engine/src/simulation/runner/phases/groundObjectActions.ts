import {
  GameEventType,
  type IGameEvent,
  type IGameState,
  type IGroundObjectDroppedPayload,
  type IGroundObjectPickedUpPayload,
} from '@/types/gameplay';
import {
  applyGroundObjectDropped,
  applyGroundObjectPickedUp,
} from '@/utils/gameplay/gameState/groundObjects';
import {
  validateGroundObjectDrop,
  validateGroundObjectPickup,
  type IGroundObjectPickupOptions,
} from '@/utils/gameplay/groundObjectActions';

import { createGameEvent } from './utils';

interface IRunnerGroundObjectPickupOptions extends IGroundObjectPickupOptions {
  readonly state: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly unitId: string;
  readonly objectId: string;
}

interface IRunnerGroundObjectDropOptions {
  readonly state: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly unitId: string;
  readonly objectId: string;
}

export function applyRunnerGroundObjectPickup({
  abilities,
  carryLocation,
  events,
  gameId,
  objectId,
  state,
  tsmPickupModifier,
  unitId,
  unitTonnage,
}: IRunnerGroundObjectPickupOptions): IGameState {
  const validation = validateGroundObjectPickup(state, unitId, objectId, {
    abilities,
    carryLocation,
    tsmPickupModifier,
    unitTonnage,
  });

  if (
    !validation.ok ||
    validation.object === undefined ||
    validation.unit === undefined ||
    validation.carryLocation === undefined
  ) {
    return state;
  }

  const payload: IGroundObjectPickedUpPayload = {
    unitId,
    objectId,
    object: validation.object,
    from: validation.object.position ?? validation.unit.position,
    carryLocation: validation.carryLocation,
    capacityTonnage: validation.capacityTonnage ?? 0,
    capacityMarginTonnage: validation.capacityMarginTonnage ?? 0,
  };

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.GroundObjectPickedUp,
      state.turn,
      state.phase,
      payload,
      unitId,
    ),
  );

  return applyGroundObjectPickedUp(state, payload);
}

export function applyRunnerGroundObjectDrop({
  events,
  gameId,
  objectId,
  state,
  unitId,
}: IRunnerGroundObjectDropOptions): IGameState {
  const validation = validateGroundObjectDrop(state, unitId, objectId);

  if (!validation.ok || validation.unit === undefined) {
    return state;
  }

  const payload: IGroundObjectDroppedPayload = {
    unitId,
    objectId,
    to: validation.unit.position,
    reason: 'drop',
  };

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.GroundObjectDropped,
      state.turn,
      state.phase,
      payload,
      unitId,
    ),
  );

  return applyGroundObjectDropped(state, payload);
}
