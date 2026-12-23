import {
  GameEventType,
  GamePhase,
  GameSide,
  type GameEventPayload,
  type GameEventVisibility,
  type IAttackResolvedPayload,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
  type IRedactedAttackResolvedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { classifyGameEventVisibility } from '@/utils/gameplay/gameEventVisibility';
import {
  canPlayerSeeUnit,
  optionalRulesEqual,
  resolveVisibilityStateWithOptionalRules,
} from '@/utils/gameplay/visibility';

import {
  filterDamageAppliedForViewer,
  filterUnitDestroyedForViewer,
  withoutEventActor,
  withoutHiddenShooter,
} from './fogOfWarCreditRedaction';

export type FogEventVisibility = GameEventVisibility;

export interface IFogOfWarConfig {
  readonly fogOfWar?: boolean;
  readonly optionalRules?: readonly string[];
}

export interface IFogOfWarFilterOptions {
  readonly fogOfWar?: boolean;
  readonly config?: IFogOfWarConfig;
  readonly cache?: FogOfWarVisibilityCache;
  readonly canSeeUnit?: (
    playerId: string,
    unitId: string,
    state: IGameState,
  ) => boolean;
}

interface IVisibilitySideAssignment {
  readonly playerId: string;
  readonly side: string;
}

type FogState = IGameState & {
  readonly sideOwners?: Partial<Record<GameSide, string>> | null;
  readonly sideAssignments?: readonly IVisibilitySideAssignment[] | null;
};

interface ICacheEntry {
  readonly state: IGameState;
  readonly stateTurn: number;
  readonly statePhase: GamePhase;
  readonly optionalRules?: readonly string[];
  readonly value: boolean;
}

export class FogOfWarVisibilityCache {
  private readonly entries = new Map<string, ICacheEntry>();

  get(
    playerId: string,
    unitId: string,
    state: IGameState,
    optionalRules?: readonly string[],
  ): boolean | undefined {
    const entry = this.entries.get(cacheKey(playerId, unitId));

    if (
      entry &&
      entry.state === state &&
      entry.stateTurn === state.turn &&
      entry.statePhase === state.phase &&
      optionalRulesEqual(entry.optionalRules, optionalRules)
    ) {
      return entry.value;
    }

    return undefined;
  }

  set(
    playerId: string,
    unitId: string,
    state: IGameState,
    value: boolean,
    optionalRules?: readonly string[],
  ): void {
    this.entries.set(cacheKey(playerId, unitId), {
      state,
      stateTurn: state.turn,
      statePhase: state.phase,
      optionalRules,
      value,
    });
  }

  invalidateUnit(unitId: string): void {
    for (const key of Array.from(this.entries.keys())) {
      if (key.endsWith(`\u0000${unitId}`)) {
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

const stateCaches = new WeakMap<IGameState, FogOfWarVisibilityCache>();

export function classifyEventVisibility(
  event: Pick<IGameEvent, 'type' | 'visibility'>,
): FogEventVisibility {
  return classifyGameEventVisibility(event);
}

export function filterEventForPlayer(
  event: IGameEvent,
  playerId: string,
  state: IGameState,
  options: IFogOfWarFilterOptions = {},
): IGameEvent | null {
  if (!isFogEnabled(options)) {
    return event;
  }

  if (event.type === GameEventType.GameCreated) {
    const payload = event.payload as IGameCreatedPayload;
    const isOwned = (unitId: string) =>
      isUnitOwnedByPlayer(playerId, unitId, state);
    if (
      payload.c3Network !== undefined ||
      payload.units.some(hasOwnerOnlyUnitConstruction)
    ) {
      return {
        ...event,
        payload: {
          ...payload,
          units: payload.units.map((unit) =>
            isOwned(unit.id) ? unit : redactNonOwnerGameCreatedUnit(unit),
          ),
          ...(payload.c3Network !== undefined
            ? {
                c3Network: {
                  networks: payload.c3Network.networks.filter((network) =>
                    network.members.some((member) => isOwned(member.entityId)),
                  ),
                },
              }
            : {}),
        },
      };
    }
  }

  const cache = options.cache ?? getStateCache(state);
  invalidateCacheForEvent(event, cache);
  const context = createFilterContext(playerId, state, options, cache);

  switch (classifyEventVisibility(event)) {
    case 'public':
      return event;
    case 'actor-only':
      return isEventActorOwnedByPlayer(event, context) ? event : null;
    case 'observer-visible':
      return filterObserverVisibleEvent(event, context);
    case 'target-visible':
      return filterTargetVisibleEvent(event, context);
  }
}

/**
 * Whether this audience knows the unit under the fog rules in `state`: it
 * owns the unit, or one of its units has it in sensor range and line of
 * sight. This is the rule an observer-visible event about the unit uses.
 * Fog off: every audience knows every unit.
 */
export function canFogAudienceSeeUnit(
  playerId: string,
  unitId: string,
  state: IGameState,
  options: IFogOfWarFilterOptions = {},
): boolean {
  if (!isFogEnabled(options)) return true;
  const cache = options.cache ?? getStateCache(state);
  return isUnitKnown(
    createFilterContext(playerId, state, options, cache),
    unitId,
  );
}

function createFilterContext(
  playerId: string,
  state: IGameState,
  options: IFogOfWarFilterOptions,
  cache: FogOfWarVisibilityCache,
): IFilterContext {
  const { visibilityState, optionalRules } =
    resolveVisibilityStateWithOptionalRules(
      state,
      options.config?.optionalRules,
    );
  return {
    playerId,
    state,
    visibilityState,
    optionalRules,
    cache,
    canSeeUnit: options.canSeeUnit ?? canPlayerSeeUnit,
  };
}

interface IFilterContext {
  readonly playerId: string;
  readonly state: IGameState;
  readonly visibilityState: IGameState;
  readonly optionalRules?: readonly string[];
  readonly cache: FogOfWarVisibilityCache;
  readonly canSeeUnit: (
    playerId: string,
    unitId: string,
    state: IGameState,
  ) => boolean;
}

type GameCreatedUnit = IGameCreatedPayload['units'][number];

/**
 * What a unit carries that only its owner may know: the saved design, where
 * everything is mounted, and the equipment and quirks the rules read. The
 * server settles shots, criticals and ammo, so a fogged client plays on
 * without them.
 */
const OWNER_ONLY_UNIT_FIELDS = [
  'activeProbes',
  'ammoConstruction',
  'armorTypeByLocation',
  'apolloWeaponIds',
  'c3Equipment',
  'caseProtection',
  'criticalSlotManifest',
  'customUnitDefinition',
  'ecmSuites',
  'hasIndustrialTSM',
  'hasStealthArmor',
  'hasTSM',
  'leftArmHasClaw',
  'leftArmHasTalons',
  'leftLegHasTalons',
  'rightArmHasClaw',
  'rightArmHasTalons',
  'rightLegHasTalons',
  'targetingComputerEquipment',
  'unitQuirks',
  'weaponLocationById',
  'weaponQuirks',
] as const satisfies readonly (keyof GameCreatedUnit)[];

function hasOwnerOnlyUnitConstruction(unit: GameCreatedUnit): boolean {
  return OWNER_ONLY_UNIT_FIELDS.some((field) => unit[field] !== undefined);
}

function redactNonOwnerGameCreatedUnit(unit: GameCreatedUnit): GameCreatedUnit {
  const publicUnit: {
    -readonly [Field in keyof GameCreatedUnit]: GameCreatedUnit[Field];
  } = { ...unit };
  for (const field of OWNER_ONLY_UNIT_FIELDS) delete publicUnit[field];
  return publicUnit;
}

function filterObserverVisibleEvent(
  event: IGameEvent,
  context: IFilterContext,
): IGameEvent | null {
  if (event.type === GameEventType.UnitDestroyed) {
    return filterUnitDestroyedForViewer(event, (id) =>
      isUnitKnown(context, id),
    );
  }

  const unitId = getPrimaryUnitId(event);

  if (!unitId) {
    return event;
  }

  return canSeeUnitCached(context, unitId)
    ? withoutHiddenShooter(event, (id) => isUnitKnown(context, id))
    : null;
}

function filterTargetVisibleEvent(
  event: IGameEvent,
  context: IFilterContext,
): IGameEvent | null {
  if (event.type === GameEventType.AttackResolved) {
    return filterAttackResolvedEvent(event, context);
  }

  if (event.type === GameEventType.DamageApplied) {
    return filterDamageAppliedForViewer(event, (id) =>
      isUnitKnown(context, id),
    );
  }

  const unitId = getPrimaryUnitId(event);

  if (!unitId) {
    return event;
  }

  return canSeeUnitCached(context, unitId)
    ? withoutHiddenShooter(event, (id) => isUnitKnown(context, id))
    : null;
}

function filterAttackResolvedEvent(
  event: IGameEvent,
  context: IFilterContext,
): IGameEvent | null {
  const payload = event.payload as IAttackResolvedPayload;
  if (isUnitKnown(context, payload.attackerId)) {
    return event;
  }

  if (!isUnitKnown(context, payload.targetId)) {
    return null;
  }

  return {
    ...withoutEventActor(event),
    payload: redactAttackResolvedPayload(payload),
  };
}

function isUnitKnown(context: IFilterContext, unitId: string): boolean {
  return (
    isUnitOwnedByPlayer(context.playerId, unitId, context.state) ||
    canSeeUnitCached(context, unitId)
  );
}

/**
 * What a viewer who does not know the shooter may learn. The number the shot
 * needed is left out because it follows from the shooter's range, movement
 * and gunnery.
 */
function redactAttackResolvedPayload(
  payload: IAttackResolvedPayload,
): IRedactedAttackResolvedPayload {
  return {
    targetId: payload.targetId,
    roll: payload.roll,
    hit: payload.hit,
    ...(payload.location !== undefined ? { location: payload.location } : {}),
    ...(payload.damage !== undefined ? { damage: payload.damage } : {}),
    ...(payload.targetHeat !== undefined
      ? { targetHeat: payload.targetHeat }
      : {}),
    ...(payload.hitGroups !== undefined
      ? { hitGroups: payload.hitGroups }
      : {}),
    ...(payload.rolls !== undefined ? { rolls: payload.rolls } : {}),
  };
}

function invalidateCacheForEvent(
  event: IGameEvent,
  cache: FogOfWarVisibilityCache,
): void {
  if (
    event.type === GameEventType.MovementDeclared ||
    event.type === GameEventType.MovementLocked
  ) {
    const unitId = getUnitIdFromPayload(event.payload);
    if (unitId) {
      cache.invalidateUnit(unitId);
    }
  }
}

function canSeeUnitCached(context: IFilterContext, unitId: string): boolean {
  const cached = context.cache.get(
    context.playerId,
    unitId,
    context.state,
    context.optionalRules,
  );

  if (cached !== undefined) {
    return cached;
  }

  const value = context.canSeeUnit(
    context.playerId,
    unitId,
    context.visibilityState,
  );
  context.cache.set(
    context.playerId,
    unitId,
    context.state,
    value,
    context.optionalRules,
  );

  return value;
}

function isEventActorOwnedByPlayer(
  event: IGameEvent,
  context: IFilterContext,
): boolean {
  const actorId = event.actorId ?? getPrimaryUnitId(event);

  if (!actorId) {
    return false;
  }

  return isUnitOwnedByPlayer(context.playerId, actorId, context.state);
}

function getPrimaryUnitId(event: IGameEvent): string | null {
  if (event.actorId) {
    return event.actorId;
  }

  return getCombatUnitIdFromPayload(event.payload);
}

function getUnitIdFromPayload(payload: GameEventPayload): string | null {
  return getPayloadStringField(payload, 'unitId');
}

function getCombatUnitIdFromPayload(payload: GameEventPayload): string | null {
  return (
    getPayloadStringField(payload, 'attackerId') ??
    getPayloadStringField(payload, 'unitId')
  );
}

function getPayloadStringField(
  payload: GameEventPayload,
  field: string,
): string | null {
  const record = payload as Readonly<Record<string, unknown>>;
  const value = record[field];
  return typeof value === 'string' ? value : null;
}

function isUnitOwnedByPlayer(
  playerId: string,
  unitId: string,
  state: IGameState,
): boolean {
  if (playerId === SPECTATOR_FOG_AUDIENCE) return false;
  const unit = state.units[unitId];
  return (
    unit !== undefined && ownerIdForUnit(unit, state as FogState) === playerId
  );
}

function ownerIdForUnit(unit: IUnitGameState, state: FogState): string {
  const ownerFromSideMap = state.sideOwners?.[unit.side];
  if (ownerFromSideMap !== undefined) return ownerFromSideMap;
  const assignment = state.sideAssignments?.find(
    (candidate) => candidate.side === unit.side,
  );
  return assignment?.playerId ?? unit.side;
}

function isFogEnabled(options: IFogOfWarFilterOptions): boolean {
  return options.fogOfWar ?? options.config?.fogOfWar ?? false;
}

function getStateCache(state: IGameState): FogOfWarVisibilityCache {
  const existing = stateCaches.get(state);
  if (existing) return existing;
  const cache = new FogOfWarVisibilityCache();
  stateCaches.set(state, cache);
  return cache;
}

function cacheKey(playerId: string, unitId: string): string {
  return `${playerId}\u0000${unitId}`;
}

// =============================================================================
// Spectator audience (M3 - add-matchmaking-and-spectator, design D6)
// =============================================================================

/**
 * Sentinel `playerId` used to filter events for a spectator audience.
 * It can never equal a real `pid_*` identity, a `sideAssignments`
 * entry, or a `unit.side` fallback, so `isUnitOwnedByPlayer` is always
 * false for a spectator - a spectator owns no game units.
 */
export const SPECTATOR_FOG_AUDIENCE = '__spectator__';

/**
 * Filter an event for a spectator audience - design D6.
 *
 * A spectator owns no game side, so it has no natural side-based
 * visibility. The defined scope is the most-redacted view: a spectator
 * of a fog-on match never sees more than the least-informed
 * participant - only `public`-classified events survive. A spectator of
 * a fog-off match receives the identical unredacted event.
 *
 * Implemented by routing through `filterEventForPlayer` with two
 * guarantees that pin the spectator to the most-redacted view
 * regardless of side metadata: the sentinel `SPECTATOR_FOG_AUDIENCE`
 * playerId (so `isUnitOwnedByPlayer` is always false) and a
 * `canSeeUnit` override that always returns false (so no
 * observer-visible / target-visible event is revealed by a
 * line-of-sight check a participant would have).
 *
 * Net effect: only `public` events pass when fog is on; when fog is
 * off, `filterEventForPlayer` short-circuits and returns the event
 * verbatim - the spectator sees everything, like any participant.
 */
export function filterEventForSpectator(
  event: IGameEvent,
  state: IGameState,
  options: Pick<IFogOfWarFilterOptions, 'fogOfWar' | 'config' | 'cache'> = {},
): IGameEvent | null {
  return filterEventForPlayer(event, SPECTATOR_FOG_AUDIENCE, state, {
    fogOfWar: options.fogOfWar,
    config: options.config,
    cache: options.cache,
    canSeeUnit: () => false,
  });
}
