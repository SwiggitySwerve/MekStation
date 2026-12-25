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
  IGameEvent,
  IGameUnit,
  IHeatPayload,
  IHexTerrain,
  ILocationDestroyedPayload,
  IMovementDeclaredPayload,
  IPilotHitPayload,
  ITerrainChangedPayload,
  ITransferDamagePayload,
  ITrooperKilledPayload,
  IUnitDestroyedPayload,
  IUnitRetreatedPayload,
  IUnitFellPayload,
  IUnitStoodPayload,
  IUnitToken,
} from '@/types/gameplay';

import { vehicleTurretFacings } from '@/lib/battle-session/unitStateToToken';
import { readBattleOpening } from '@/lib/events/replay/RecordedBattleOpening';
import {
  GameEventType,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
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
  isCenterTorsoLocation,
} from './useHexMapStateFromEvents.pips';
import {
  accumulatorToToken,
  applyPlatoonCount,
  seedAccumulator,
} from './useHexMapStateFromEvents.tokens';

export interface ReplayHexMapState {
  readonly tokens: readonly IUnitToken[];
  readonly hexTerrain: readonly IHexTerrain[];
  readonly mapRadius: number;
}

interface ReplayProjectionContext {
  readonly accumulators: Map<string, UnitAccumulator>;
  mapRadius: number;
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
  [GameEventType.MovementDeclared]: applyMovementDeclaredEvent,
  [GameEventType.MovementInterrupted]: applyMovementInterruptedEvent,
  [GameEventType.DamageApplied]: applyDamageAppliedEvent,
  [GameEventType.LocationDestroyed]: applyLocationDestroyedEvent,
  [GameEventType.TransferDamage]: applyTransferDamageEvent,
  [GameEventType.UnitDestroyed]: applyUnitDestroyedEvent,
  [GameEventType.UnitRetreated]: applyUnitRetreatedEvent,
  [GameEventType.TrooperKilled]: applyTrooperKilledEvent,
  [GameEventType.UnitFell]: applyUnitFellEvent,
  [GameEventType.UnitStood]: applyUnitStoodEvent,
  [GameEventType.HeatGenerated]: applyHeatEvent,
  [GameEventType.HeatDissipated]: applyHeatEvent,
  [GameEventType.PilotHit]: applyPilotHitEvent,
  [GameEventType.GmCorrectionApplied]: applyGmCorrectionToToken,
  [GameEventType.ComponentDestroyed]: applyComponentDestroyedEvent,
  [GameEventType.CriticalHitResolved]: applyCriticalHitResolvedEvent,
};

function createReplayProjectionContext(): ReplayProjectionContext {
  return {
    accumulators: new Map<string, UnitAccumulator>(),
    mapRadius: 0,
  };
}

function proneAfterMovementDeclared(
  currentProne: boolean,
  payload: IMovementDeclaredPayload,
): boolean {
  const wentProne =
    payload.steps?.some((step) => step.kind === 'goProne') ?? false;
  if (payload.hullDownEntryAttempt === true) return false;
  if (payload.goProneAttempt === true || wentProne) return true;
  if (payload.standUpAttempt === true) return payload.standUpSucceeded !== true;
  if (currentProne && payload.movementType !== MovementType.Stationary) {
    return false;
  }
  return currentProne;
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
  const side = id.startsWith('opponent-') ? GameSide.Opponent : GameSide.Player;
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
    context.accumulators.set(unit.id, seedAccumulator(unit));
  });
  context.mapRadius = 17;

  if (discoveredUnits.size === 0) return;
  logger.warn(
    `[useHexMapStateFromEvents] No GameCreated event found; ` +
      `synthesized ${discoveredUnits.size} Mech-default tokens from ` +
      `actorIds. Re-run the swarm post-#542 for full token fidelity.`,
  );
}

function applyReplayEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  REPLAY_EVENT_HANDLERS[event.type]?.(event, context);
}

/**
 * Resets the projection to the GameCreated payload: reads mapRadius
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
  context.mapRadius = payload.config.mapRadius;
  context.accumulators.clear();
  payload.units.forEach((unit, index) => {
    const acc = seedAccumulator(unit);
    acc.position = placements[index].position;
    acc.facing = placements[index].facing;
    context.accumulators.set(unit.id, acc);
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
  acc.prone = proneAfterMovementDeclared(acc.prone, payload);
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

  applyPlatoonCount(acc, payload);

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

function applyUnitDestroyedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitDestroyedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) acc.isDestroyed = true;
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
  if (acc) acc.prone = true;
}

function applyUnitStoodEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IUnitStoodPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) acc.prone = false;
}

function applyHeatEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IHeatPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) acc.currentHeat = payload.newTotal;
}

function applyPilotHitEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  const payload = event.payload as IPilotHitPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) acc.pilotWounds = payload.totalWounds;
}

function applyMechPipDamage(
  payload: { unitId: string; location: string; componentType: string },
  context: ReplayProjectionContext,
): void {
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

function applyComponentDestroyedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  applyMechPipDamage(event.payload as IComponentDestroyedPayload, context);
}

function applyCriticalHitResolvedEvent(
  event: IGameEvent,
  context: ReplayProjectionContext,
): void {
  applyMechPipDamage(event.payload as ICriticalHitResolvedPayload, context);
}

/**
 * Turrets come from the engine's own fold: what turns them, locks them and
 * brings them back is not repeated here. Only a log with a vehicle pays for it.
 */
function applyVehicleTurrets(
  events: readonly IGameEvent[],
  currentSequence: number,
  { accumulators }: ReplayProjectionContext,
): void {
  const vehicles = Array.from(accumulators.values()).filter(
    (acc) => acc.turrets !== undefined,
  );
  if (vehicles.length === 0) return;
  const { units } = deriveState(
    events[0].gameId,
    events.filter((event) => event.sequence <= currentSequence),
  );
  for (const acc of vehicles) {
    const unit = units[acc.unitId];
    if (unit) acc.turrets = vehicleTurretFacings(unit);
  }
}

function deriveTokens(
  events: readonly IGameEvent[],
  currentSequence: number,
): Omit<ReplayHexMapState, 'hexTerrain'> {
  const context = createReplayProjectionContext();

  seedLegacyAccumulators(events, currentSequence, context);

  for (const event of events) {
    if (event.sequence > currentSequence) break;
    applyReplayEvent(event, context);
  }
  applyVehicleTurrets(events, currentSequence, context);

  return {
    tokens: Array.from(context.accumulators.values()).map(accumulatorToToken),
    mapRadius: context.mapRadius,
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
    ...deriveTokens(events, currentSequence),
    hexTerrain: deriveHexTerrain(events, currentSequence),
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

/** The last event at or before the cursor that sets terrain. */
function lastTerrainSequence(
  events: readonly IGameEvent[],
  currentSequence: number,
): number {
  let last = -Infinity;
  for (const { sequence, type } of events) {
    if (sequence > currentSequence) break;
    if (TERRAIN_EVENT_HANDLERS[type]) last = sequence;
  }
  return last;
}

/**
 * The map at the cursor. Its terrain stays the same array until the cursor
 * passes an event that sets terrain: a new one redraws every hex.
 */
export function useHexMapStateFromEvents(
  events: readonly IGameEvent[],
  currentSequence: number,
): ReplayHexMapState {
  const verified = useMemo(() => withVerifiedOpening(events), [events]);
  const state = useMemo(
    () => deriveTokens(verified, currentSequence),
    [verified, currentSequence],
  );
  const terrainSequence = lastTerrainSequence(verified, currentSequence);
  const hexTerrain = useMemo(
    () => deriveHexTerrain(verified, terrainSequence),
    [verified, terrainSequence],
  );
  return useMemo(() => ({ ...state, hexTerrain }), [state, hexTerrain]);
}
