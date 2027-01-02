import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { IC3NetworkState } from '@/utils/gameplay/c3Network';

import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import {
  GameEventType,
  GamePhase,
  type GameSide,
  type IEncounterMeta,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameEndedPayload,
  type IGameEvent,
  type IGameStartedPayload,
  type IGameUnit,
  type IHexTerrain,
  type IRepresentedGroundObjectState,
  type IRepresentedMinefieldState,
} from '@/types/gameplay';

import {
  readBattleOpening,
  battleConfigForRecording,
  openingStamp,
} from '../battleOpening';
import { searchlightOpening } from '../searchlights';
import { withStartHexes } from '../startHexes';
import { badAirOpening } from '../thinAir';
import { TORSO_LOSS_OPENING } from '../torsoLoss';
import { withPassengersAboard } from '../transport/startAboard';
import { createEventBase } from './base';

interface ICreateGameCreatedEventInput {
  readonly sequencedTurns?: boolean;
  readonly gameId: string;
  readonly config: IGameConfig;
  readonly units: readonly IGameUnit[];
  readonly encounterMeta?: IEncounterMeta;
  readonly objectives?: Record<string, IObjectiveMarker>;
  readonly mission?: IGameCreatedPayload['mission'];
  readonly hexTerrain?: readonly IHexTerrain[];
  readonly tunnels?: IGameCreatedPayload['tunnels'];
  readonly c3Network?: IC3NetworkState;
  readonly groundObjects?: Record<string, IRepresentedGroundObjectState>;
  readonly minefields?: Readonly<Record<string, IRepresentedMinefieldState>>;
  /** Start units on dry, open ground (`startHexes.ts`). Not recorded. */
  readonly preferOpenStarts?: boolean;
}

/**
 * The optional parts are documented on `IGameCreatedPayload` and
 * `IEncounterMeta`. A producer resolves abstract or random minefields to
 * coordinates before this event, and combat refreshes C3 member positions and
 * lifecycle state from live unit state before using `c3Network`.
 */
export function createGameCreatedEvent(
  input: ICreateGameCreatedEventInput,
): IGameEvent {
  const config = battleConfigForRecording(input.config, input.gameId);
  const tunnels =
    input.tunnels?.length && config.optionalRules.includes(MEKSTATION_TUNNELS)
      ? { tunnels: input.tunnels }
      : {};
  const opening: IGameCreatedPayload = {
    ...openingStamp({
      config,
      hexTerrain: input.hexTerrain,
      ...tunnels,
      sequencedTurns: input.sequencedTurns ?? false,
    }),
    ...(input.sequencedTurns ? {} : { meleeDamageOnce: true as const }),
    config,
    units: input.units,
    ...searchlightOpening(input.config),
    ...badAirOpening(input.config),
    ...TORSO_LOSS_OPENING,
    minesMetOnTheWay: true,
    movementHeatWaits: true,
    ...(input.config.fogOfWar ? { flightSight: true as const } : {}),
    ...(input.encounterMeta !== undefined
      ? { encounterMeta: input.encounterMeta }
      : {}),
    ...(input.hexTerrain !== undefined && input.hexTerrain.length > 0
      ? { hexTerrain: input.hexTerrain }
      : {}),
    ...tunnels,
    ...(input.objectives !== undefined &&
    Object.keys(input.objectives).length > 0
      ? { objectives: input.objectives }
      : {}),
    ...(input.mission !== undefined ? { mission: input.mission } : {}),
    ...(input.c3Network !== undefined && input.c3Network.networks.length > 0
      ? { c3Network: input.c3Network }
      : {}),
    ...(input.groundObjects !== undefined &&
    Object.keys(input.groundObjects).length > 0
      ? { groundObjects: input.groundObjects }
      : {}),
    ...(input.minefields !== undefined &&
    Object.keys(input.minefields).length > 0
      ? { minefields: input.minefields }
      : {}),
  };
  const seated = { ...opening, units: withPassengersAboard(opening) };
  const payload = {
    ...seated,
    units: withStartHexes(seated, input.preferOpenStarts),
  };
  return {
    ...createEventBase(
      input.gameId,
      0,
      GameEventType.GameCreated,
      0,
      GamePhase.Initiative,
    ),
    payload: readBattleOpening(payload),
  };
}

export function createGameStartedEvent(
  gameId: string,
  sequence: number,
  firstSide: GameSide,
): IGameEvent {
  const payload: IGameStartedPayload = { firstSide };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.GameStarted,
      1,
      GamePhase.Initiative,
    ),
    payload,
  };
}

export function createGameEndedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  phase: GamePhase,
  winner: GameSide | 'draw',
  reason: 'destruction' | 'concede' | 'turn_limit' | 'objective' | 'aborted',
): IGameEvent {
  // `turns` spares summary consumers a scan for the last `TurnStarted` event.
  const payload: IGameEndedPayload = { winner, reason, turns: turn };
  return {
    ...createEventBase(gameId, sequence, GameEventType.GameEnded, turn, phase),
    payload,
  };
}
