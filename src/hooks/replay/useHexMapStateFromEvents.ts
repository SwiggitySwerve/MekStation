/**
 * useHexMapStateFromEvents - pure projection from typed `IGameEvent` log
 * to `<HexMapDisplay>` state.
 *
 * Per `add-replay-viewer-from-ndjson` (combat-analytics delta -
 * "Replay State-From-Events Reducer Contract"): walks `events` in
 * monotonic `sequence` order up to and including the highest event with
 * `event.sequence <= currentSequence`, applying the covered on-map event
 * families. All other event types pass through silently.
 */

import { useMemo } from 'react';

import type {
  IComponentDestroyedPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameCreatedPayload,
  IGmCorrectionAppliedPayload,
  IGameEvent,
  IGameState,
  IGameUnit,
  IHexTerrain,
  ILocationDestroyedPayload,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IPhaseChangedPayload,
  IPSRResolvedPayload,
  ITerrainChangedPayload,
  ITransferDamagePayload,
  ITrooperKilledPayload,
  IUnitDestroyedPayload,
  IUnitEjectedPayload,
  IUnitArrivedPayload,
  IUnitBoardedPayload,
  IUnitGotOffPayload,
  IUnitCameUpPayload,
  IUnitWentBelowPayload,
  IUnitRetreatedPayload,
  IUnitFellPayload,
  IUnitStoodPayload,
  IUnitStuckPayload,
  IUnitToken,
} from '@/types/gameplay';

import {
  turnedTorsoFacing,
  vehicleTurretFacings,
} from '@/lib/battle-session/unitStateToToken';
import { readBattleOpening } from '@/lib/events/replay/RecordedBattleOpening';
import {
  GameEventType,
  type GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import {
  boardOfBattle,
  hexagonOf,
  type IBoardSize,
  recordOfSize,
} from '@/utils/gameplay/boardShape';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  declaredPosture,
  endOfMoveProne,
  postureAfterInterruption,
} from '@/utils/gameplay/gameState/movementPosture';
import { hitsTakenBack } from '@/utils/gameplay/gmEquipmentCorrection';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  applyJumpUnstick,
  applyUnstickRoll,
} from '@/utils/gameplay/movement/stuckState';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { logger } from '@/utils/logger';

import type { UnitAccumulator } from './useHexMapStateFromEvents.tokens';

import { applyGmCorrectionToToken } from './useHexMapStateFromEvents.gmCorrection';
import { applyMovementInterruptedEvent } from './useHexMapStateFromEvents.movementInterrupted';
import {
  applyComponentDestroyedToPips,
  applyDamageAppliedToPips,
  applyLocationDestroyedToPips,
  canonicalMechLocationCode,
  carriedDamagePips,
  isCenterTorsoLocation,
  uniformArmorPipState,
} from './useHexMapStateFromEvents.pips';
import {
  accumulatorToToken,
  applyTrooperHit,
  seedAccumulator,
} from './useHexMapStateFromEvents.tokens';
import { createReplayStateReader } from './useSharedReplayPlayer.helpers';

export interface ReplayHexMapState {
  readonly tokens: readonly IUnitToken[];
  readonly hexTerrain: readonly IHexTerrain[];
  readonly mapRadius: number;
  /** Of a long or wide map. */
  readonly mapHalfWidth?: number;
  /** What the battle was fought over, as it stood at this event. */
  readonly objectives?: IGameState['objectives'];
  readonly mission?: IGameCreatedPayload['mission'];
  readonly tunnels?: IGameCreatedPayload['tunnels'];
}

interface ReplayProjectionContext {
  readonly accumulators: Map<string, UnitAccumulator>;
  /** Units of the opening that have not arrived yet. */
  readonly coming: Map<string, UnitAccumulator>;
  size: IBoardSize;
  /** Set by the first change of phase in the log. */
  phase?: GamePhase;
}

type TerrainByHex = Map<string, IHexTerrain>;

/**
 * The only events that set terrain, and the only code that can write it. The
 * map redraws its hexes when the cursor passes one of these.
 */
const TERRAIN_EVENT_HANDLERS: Readonly<
  Partial<
    Record<
      GameEventType,
      (event: IGameEvent, terrainByHex: TerrainByHex) => void
    >
  >
> = {
  [GameEventType.GameCreated]: applyOpeningTerrain,
  [GameEventType.TerrainChanged]: applyTerrainChangedEvent,
};

type ReplayEventHandler = (
  event: IGameEvent,
  context: ReplayProjectionContext,
) => void;

const REPLAY_EVENT_HANDLERS: Readonly<
  Partial<Record<GameEventType, ReplayEventHandler>>
> = {
  [GameEventType.GameCreated]: applyGameCreatedEvent,
  [GameEventType.PhaseChanged]: (event, context) => {
    context.phase = (event.payload as IPhaseChangedPayload).toPhase;
  },
  [GameEventType.MovementDeclared]: applyMovementDeclaredEvent,
  [GameEventType.MovementInterrupted]: (event, context) => {
    applyMovementInterruptedEvent(event, context);
    applyMoveEndEvent(event, context);
  },
  [GameEventType.MovementLocked]: applyMoveEndEvent,
  [GameEventType.UnitStuck]: applyMoveEndEvent,
  [GameEventType.PSRResolved]: (event, context) => {
    const payload = event.payload as IPSRResolvedPayload;
    const acc = context.accumulators.get(payload.unitId);
    if (acc) Object.assign(acc, applyUnstickRoll(acc, payload));
  },
  [GameEventType.DamageApplied]: applyDamageAppliedEvent,
  [GameEventType.LocationDestroyed]: applyLocationDestroyedEvent,
  [GameEventType.TransferDamage]: applyTransferDamageEvent,
  [GameEventType.UnitDestroyed]: applyUnitWreckedEvent,
  [GameEventType.UnitEjected]: applyUnitWreckedEvent,
  [GameEventType.UnitArrived]: applyUnitArrivedEvent,
  [GameEventType.UnitBoarded]: applyUnitBoardedEvent,
  [GameEventType.UnitGotOff]: applyUnitGotOffEvent,
  [GameEventType.UnitWentBelow]: applyUnitWentBelowEvent,
  [GameEventType.UnitCameUp]: applyUnitCameUpEvent,
  [GameEventType.UnitRetreated]: applyUnitRetreatedEvent,
  [GameEventType.TrooperKilled]: applyTrooperKilledEvent,
  [GameEventType.UnitFell]: applyUnitFellEvent,
  [GameEventType.UnitStood]: applyUnitStoodEvent,
  [GameEventType.GmCorrectionApplied]: applyGmCorrectionToToken,
  [GameEventType.ComponentDestroyed]: applyMechPipDamage,
  [GameEventType.CriticalHitResolved]: applyMechPipDamage,
};

function createReplayProjectionContext(): ReplayProjectionContext {
  return {
    accumulators: new Map<string, UnitAccumulator>(),
    coming: new Map<string, UnitAccumulator>(),
    size: hexagonOf(0),
  };
}

function hasGameCreatedEvent(events: readonly IGameEvent[]): boolean {
  return events.some((event) => event.type === GameEventType.GameCreated);
}

function legacyUnitIdsFromEvent(event: IGameEvent): readonly string[] {
  const ids: string[] = [];
  if (event.actorId !== undefined) ids.push(event.actorId);

  const payloadUnitId = (event.payload as { unitId?: string }).unitId;
  if (payloadUnitId !== undefined) ids.push(payloadUnitId);

  return ids;
}

function syntheticUnitForId(id: string): IGameUnit {
  const side =
    ALL_GAME_SIDES.find((each) => id.startsWith(`${each}-`)) ?? GameSide.Player;
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `synthetic-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function discoverLegacyUnits(
  events: readonly IGameEvent[],
  currentSequence: number,
): Map<string, IGameUnit> {
  const discoveredUnits = new Map<string, IGameUnit>();

  for (const event of events) {
    if (event.sequence > currentSequence) break;
    for (const id of legacyUnitIdsFromEvent(event)) {
      if (!discoveredUnits.has(id)) {
        discoveredUnits.set(id, syntheticUnitForId(id));
      }
    }
  }

  return discoveredUnits;
}

function seedLegacyAccumulators(
  events: readonly IGameEvent[],
  currentSequence: number,
  context: ReplayProjectionContext,
): void {
  if (events.length === 0 || hasGameCreatedEvent(events)) return;

  const discoveredUnits = discoverLegacyUnits(events, currentSequence);
  discoveredUnits.forEach((unit) => {
    const acc = seedAccumulator(unit);
    // Nothing says how the unit entered the battle.
    acc.armorPipState = uniformArmorPipState(acc.mechArchetype, 'missing');
    context.accumulators.set(unit.id, acc);
  });
  context.size = hexagonOf(17);

  if (discoveredUnits.size === 0) return;
  logger.warn(
    `[useHexMapStateFromEvents] No GameCreated event found; ` +
      `synthesized ${discoveredUnits.size} Mech-default tokens from ` +
      `actorIds. Re-run the swarm post-#542 for full token fidelity.`,
  );
}

/**
 * Resets the projection to the GameCreated payload: reads the map's size
 * and seeds one token per unit at the deploy hex and
 * facing deployPlacementsFor returns for it (the engine's own GameCreated
 * placement), replacing seedAccumulator's origin/North default.
 */
function applyGameCreatedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { payload, placements } = readBattleDeployment(
    event.payload as IGameCreatedPayload,
  );
  context.size = boardOfBattle(payload.config);
  context.accumulators.clear();
  context.coming.clear();
  payload.units.forEach((unit, index) => {
    const acc = seedAccumulator(unit);
    acc.position = placements[index].position;
    acc.facing = placements[index].facing;
    acc.carrierId = unit.aboard?.carrierId;
    if (acc.unitType === TokenUnitType.Mech)
      acc.armorPipState = carriedDamagePips(
        unit,
        acc.mechArchetype,
        payload.wholeTorsoLoss,
      );
    (unit.arrivesOnTurn === undefined
      ? context.accumulators
      : context.coming
    ).set(unit.id, acc);
  });
}

function applyOpeningTerrain(
  event: IGameEvent,
  terrainByHex: TerrainByHex,
): void {
  const { hexTerrain } = readBattleOpening(
    event.payload as IGameCreatedPayload,
  );
  terrainByHex.clear();
  for (const terrain of hexTerrain ?? []) {
    terrainByHex.set(coordToKey(terrain.coordinate), terrain);
  }
}

function applyTerrainChangedEvent(
  event: IGameEvent,
  terrainByHex: TerrainByHex,
): void {
  const payload = event.payload as ITerrainChangedPayload;
  const key = coordToKey(payload.hex);
  const existing = terrainByHex.get(key);
  terrainByHex.set(key, {
    coordinate: payload.hex,
    elevation: payload.elevation ?? existing?.elevation ?? 0,
    features: terrainFeaturesFromString(payload.terrain),
  });
}

function applyMovementDeclaredEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IMovementDeclaredPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;

  acc.position = payload.to;
  acc.facing = payload.facing;
  Object.assign(acc, applyJumpUnstick(acc, payload.movementType));
  // The stance by the battle's own rule (`gameState/movementPosture.ts`).
  Object.assign(acc, declaredPosture(acc, payload));
  // An old hosted match shows an enemy's move after the phase that ended it.
  if (context.phase && context.phase !== event.phase)
    Object.assign(acc, endOfMoveProne(acc));
}

/** What the end of a move, or its loss, does to the drop that was to end it. */
function applyMoveEndEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId, cause } = event.payload as Partial<
    Pick<IMovementInterruptedPayload, 'unitId' | 'cause'>
  >;
  const acc = context.accumulators.get(unitId ?? event.actorId ?? '');
  if (!acc) return;
  if (event.type === GameEventType.MovementInterrupted && cause) {
    Object.assign(acc, postureAfterInterruption(acc, cause));
  } else if (event.type === GameEventType.UnitStuck) {
    // A move that bogs down never reaches its drop or its hull down.
    acc.isStuck = true;
    acc.canUnstickByJumping =
      (event.payload as IUnitStuckPayload).canUnstickByJumping === true;
    acc.hullDown = false;
    Object.assign(acc, endOfMoveProne(acc));
  } else {
    Object.assign(acc, endOfMoveProne(acc));
  }
}

function locationKeyForDamageTracking(location: string): string {
  return canonicalMechLocationCode(location) ?? location;
}

function markDamagedLocation(acc: UnitAccumulator, location: string): void {
  const next = new Set(acc.damagedLocations);
  next.add(locationKeyForDamageTracking(location));
  acc.damagedLocations = next;
}

function markDestroyedLocation(acc: UnitAccumulator, location: string): void {
  markDamagedLocation(acc, location);
  if (isCenterTorsoLocation(location)) {
    acc.isDestroyed = true;
  }
  if (acc.unitType === TokenUnitType.Mech) {
    acc.armorPipState = applyLocationDestroyedToPips(
      acc.armorPipState,
      acc.mechArchetype,
      location,
    );
  }
}

function applyDamageAppliedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IDamageAppliedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;

  applyTrooperHit(acc, payload);

  if (acc.unitType === TokenUnitType.Mech) {
    acc.armorPipState = applyDamageAppliedToPips(
      acc.armorPipState,
      acc.mechArchetype,
      payload,
      acc.initialStructureByCode,
    );
  }

  if (payload.locationDestroyed === true || payload.structureRemaining <= 0) {
    markDestroyedLocation(acc, payload.location);
  }
}

/** A squad token shows the troopers still alive. */
function applyTrooperKilledEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as ITrooperKilledPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;
  acc.perType = { ...acc.perType, trooperCount: payload.survivingTroopers };
}

function applyLocationDestroyedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as ILocationDestroyedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;

  markDestroyedLocation(acc, payload.location);
  if (payload.cascadedTo !== undefined) {
    markDestroyedLocation(acc, payload.cascadedTo);
  }
}

function applyTransferDamageEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as ITransferDamagePayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;

  markDamagedLocation(acc, payload.fromLocation);
  if (acc.unitType === TokenUnitType.Mech) {
    acc.armorPipState = applyLocationDestroyedToPips(
      acc.armorPipState,
      acc.mechArchetype,
      payload.fromLocation,
    );
  }
}

/** A destroyed unit is a wreck, and so is one whose pilot ejected. */
function applyUnitWreckedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitDestroyedPayload | IUnitEjectedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;
  acc.isDestroyed = true;
  // One lost inside its carrier lies where the carrier is.
  const carrier = context.accumulators.get(acc.carrierId ?? '');
  if (carrier) acc.position = carrier.position;
  acc.carrierId = undefined;
}

function applyUnitBoardedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId, carrierId } = event.payload as IUnitBoardedPayload;
  const acc = context.accumulators.get(unitId);
  if (acc) acc.carrierId = carrierId;
}

function applyUnitGotOffEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId, position, facing } = event.payload as IUnitGotOffPayload;
  const acc = context.accumulators.get(unitId);
  if (!acc) return;
  acc.carrierId = undefined;
  acc.position = position;
  acc.facing = facing;
}

function applyUnitWentBelowEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId } = event.payload as IUnitWentBelowPayload;
  const acc = context.accumulators.get(unitId);
  if (acc) acc.isBelow = true;
}

function applyUnitCameUpEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId, position, facing } = event.payload as IUnitCameUpPayload;
  const acc = context.accumulators.get(unitId);
  if (!acc) return;
  acc.isBelow = false;
  acc.position = position;
  acc.facing = facing;
}

/** A reinforcement comes onto the map, with who rides in it. */
function applyUnitArrivedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const { unitId, position, facing } = event.payload as IUnitArrivedPayload;
  for (const [id, acc] of context.coming) {
    if (id !== unitId && acc.carrierId !== unitId) continue;
    acc.position = position;
    acc.facing = facing;
    context.coming.delete(id);
    context.accumulators.set(id, acc);
  }
}

/** A unit that withdrew is off the map. */
function applyUnitRetreatedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitRetreatedPayload;
  context.accumulators.delete(payload.unitId);
}

function applyUnitFellEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitFellPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc) return;
  Object.assign(acc, {
    prone: true,
    hullDown: false,
    facing: payload.newFacing,
  });
}

function applyUnitStoodEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitStoodPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) acc.prone = false;
}

function applyMechPipDamage(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as
    | IComponentDestroyedPayload
    | ICriticalHitResolvedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (!acc || acc.unitType !== TokenUnitType.Mech) return;

  const locationAlreadyDestroyed = acc.damagedLocations.has(
    locationKeyForDamageTracking(payload.location),
  );
  acc.armorPipState = applyComponentDestroyedToPips(
    acc.armorPipState,
    payload.location,
    payload.componentType,
    locationAlreadyDestroyed,
    acc.mechArchetype,
  );
}

/**
 * Turrets and torsos come from the engine's own fold: what turns them, locks
 * them and brings them back is not repeated here. Only a log with a vehicle or
 * a turned unit pays for it.
 */
function applyTurretsAndTorsos(
  shown: readonly IGameEvent[],
  { accumulators }: ReplayProjectionContext,
  stateAt: ReplayStateReader,
): void {
  const units = Array.from(accumulators.values());
  if (
    !units.some((acc) => acc.turrets !== undefined) &&
    !shown.some((event) => TORSO_EVENTS.has(event.type))
  ) {
    return;
  }
  const state = stateAt(shown.length - 1);
  for (const acc of units) {
    const unit = state.units[acc.unitId];
    if (!unit) continue;
    if (acc.turrets) acc.turrets = vehicleTurretFacings(unit);
    else acc.torso = turnedTorsoFacing(acc.unitId, unit, unit.unitType);
  }
}

/** Only these turn a torso. */
const TORSO_EVENTS: ReadonlySet<GameEventType> = new Set([
  GameEventType.FacingChanged,
  GameEventType.GmCorrectionApplied,
]);

const OBJECTIVE_EVENTS: ReadonlySet<GameEventType> = new Set([
  GameEventType.GameCreated,
  GameEventType.ObjectiveCaptured,
  GameEventType.ObjectiveProgress,
  GameEventType.ObjectiveLost,
]);

/** Whether this event sets an objective; a game master's correction may. */
const setsObjectives = ({ type, payload }: IGameEvent): boolean =>
  OBJECTIVE_EVENTS.has(type) ||
  (type === GameEventType.GmCorrectionApplied &&
    (payload as IGmCorrectionAppliedPayload).family === 'objective');

/** The tunnels and the mission of the opening, and who holds its points, from the engine's fold. */
function replayedMission(
  events: readonly IGameEvent[],
  currentSequence: number,
): Pick<ReplayHexMapState, 'mission' | 'objectives' | 'tunnels'> {
  const opening = events[0];
  if (opening?.type !== GameEventType.GameCreated) return {};
  const { mission, objectives, tunnels } =
    opening.payload as IGameCreatedPayload;
  const fixed = { ...(mission && { mission }), ...(tunnels && { tunnels }) };
  if (!objectives) return fixed;
  const told = events.filter(
    (event) => event.sequence <= currentSequence && setsObjectives(event),
  );
  return {
    ...fixed,
    objectives: deriveState(opening.gameId, told).objectives,
  };
}

/**
 * The events without each critical hit a game master took back, and without
 * the `ComponentDestroyed` that follows it for the same slot.
 */
function withoutHitsTakenBack(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const taken = hitsTakenBack(events);
  if (taken.size === 0) return events;
  const slotOf = ({ payload }: IGameEvent): string => {
    const { unitId, location, slotIndex } =
      payload as IComponentDestroyedPayload;
    return JSON.stringify([unitId, location, slotIndex]);
  };
  const working = new Set<string>();
  return events.filter((event) => {
    if (taken.has(event.sequence)) {
      working.add(slotOf(event));
      return false;
    }
    return !(
      event.type === GameEventType.ComponentDestroyed &&
      working.delete(slotOf(event))
    );
  });
}

type ReplayStateReader = ReturnType<typeof createReplayStateReader>;

const readerOf = (events: readonly IGameEvent[]): ReplayStateReader =>
  createReplayStateReader(events[0]?.gameId ?? '', events);

function deriveTokens(
  events: readonly IGameEvent[],
  currentSequence: number,
  stateAt: ReplayStateReader,
): Pick<ReplayHexMapState, 'tokens' | 'mapRadius' | 'mapHalfWidth'> {
  const context = createReplayProjectionContext();

  seedLegacyAccumulators(events, currentSequence, context);

  const told = events.filter(({ sequence }) => sequence <= currentSequence);
  for (const event of withoutHitsTakenBack(told))
    REPLAY_EVENT_HANDLERS[event.type]?.(event, context);
  applyTurretsAndTorsos(told, context, stateAt);

  const units = Array.from(context.accumulators.values());
  return {
    tokens: units
      .filter(({ carrierId, isBelow }) => carrierId === undefined && !isBelow)
      .map((acc) =>
        accumulatorToToken(
          acc,
          units.filter(({ carrierId }) => carrierId === acc.unitId).length,
        ),
      ),
    ...recordOfSize(context.size),
  };
}

function deriveHexTerrain(
  events: readonly IGameEvent[],
  currentSequence: number,
): readonly IHexTerrain[] {
  const terrainByHex: TerrainByHex = new Map();
  for (const event of events) {
    if (event.sequence > currentSequence) break;
    TERRAIN_EVENT_HANDLERS[event.type]?.(event, terrainByHex);
  }
  return Array.from(terrainByHex.values());
}

export function deriveHexMapStateFromEvents(
  events: readonly IGameEvent[],
  currentSequence: number,
): ReplayHexMapState {
  return {
    ...deriveTokens(events, currentSequence, readerOf(events)),
    hexTerrain: deriveHexTerrain(events, currentSequence),
    ...replayedMission(events, currentSequence),
  };
}

/**
 * The log with its opening already verified. readBattleOpening knows the copy
 * it returns, so a projection of this log does not verify the opening again.
 */
function withVerifiedOpening(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  return events.map((event) =>
    event.type === GameEventType.GameCreated
      ? {
          ...event,
          payload: readBattleOpening(event.payload as IGameCreatedPayload),
        }
      : event,
  );
}

const setsTerrain = ({ type }: IGameEvent): boolean =>
  TERRAIN_EVENT_HANDLERS[type] !== undefined;

/** The last event at or before the cursor that is one of those asked for. */
function lastSequenceOf(
  events: readonly IGameEvent[],
  currentSequence: number,
  wanted: (event: IGameEvent) => boolean,
): number {
  let last = -Infinity;
  for (const event of events) {
    if (event.sequence > currentSequence) break;
    if (wanted(event)) last = event.sequence;
  }
  return last;
}

/**
 * The map at the cursor. Its terrain and its objectives stay the same objects
 * until the cursor passes an event that sets them: a new terrain redraws every
 * hex.
 */
export function useHexMapStateFromEvents(
  events: readonly IGameEvent[],
  currentSequence: number,
  /** The state after every event, for a live board only: a replay steps back. */
  finalState?: IGameState,
): ReplayHexMapState {
  const verified = useMemo(() => withVerifiedOpening(events), [events]);
  // It holds what it folded, so a step applies one event, not the whole log.
  const stateAt = useMemo(
    () => (finalState ? () => finalState : readerOf(verified)),
    [verified, finalState],
  );
  const state = useMemo(
    () => deriveTokens(verified, currentSequence, stateAt),
    [verified, currentSequence, stateAt],
  );
  const terrainSequence = lastSequenceOf(
    verified,
    currentSequence,
    setsTerrain,
  );
  const hexTerrain = useMemo(
    () => deriveHexTerrain(verified, terrainSequence),
    [verified, terrainSequence],
  );
  const objectiveSequence = lastSequenceOf(
    verified,
    currentSequence,
    setsObjectives,
  );
  const mission = useMemo(
    () => replayedMission(verified, objectiveSequence),
    [verified, objectiveSequence],
  );
  return useMemo(
    () => ({ ...state, hexTerrain, ...mission }),
    [state, hexTerrain, mission],
  );
}
