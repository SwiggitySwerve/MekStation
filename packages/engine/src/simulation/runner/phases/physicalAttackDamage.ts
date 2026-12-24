import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import {
  type CombatLocation,
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  resolveCriticalHits,
  type CriticalSlotManifest,
  type ICriticalResolutionResult,
} from '@/utils/gameplay/criticalHitResolution';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';
import {
  physicalCriticalLocationEvents,
  retainPhysicalCriticalPayloads,
} from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from '@/utils/gameplay/nativeAttackHitEvents';
import {
  determineDfaAttackerLegLocation,
  rollMeleeHitLocation,
} from '@/utils/gameplay/physicalAttacks';
import { applyPhysicalEquipmentCriticalEvents } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';
import { spikedBlow } from '@/utils/gameplay/physicalAttacks/spikes';
import { criticalSlotsNow } from '@/utils/gameplay/weaponExplosion';
import { entryAt } from '@/utils/indexed';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';
import { emitPhysicalCriticalEvents } from './physicalAttackCriticalEvents';
import {
  applyPhysicalAmmoExplosions,
  applyPhysicalDamage,
  getOrSeedPhysicalCriticalManifest,
} from './physicalAttackDamageApplication';
import { appendUnitDestroyedEvent } from './utils';
import { applyCriticalPSRTriggers } from './weaponAttackPsrTriggers';

export function applyPhysicalDamageClusters(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  clusters: readonly number[];
  hitTable: import('@/utils/gameplay/physicalAttacks/types').PhysicalHitTable;
  hitArc?: FiringArc;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  sourceUnitId?: string;
  firstHitLocation?: CombatLocation;
  firstHitEdge?: IHitLocationEdgeSpend;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  grid?: IHexGrid;
  /** A lance blow, which may pierce the armor it leaves. */
  lance?: boolean;
  /** A toxin cloud, which open ground does not double. */
  gas?: boolean;
  /** Set when spikes on the struck unit answer the unit on the other side. */
  spikes?: ISpikedCluster;
  /** The blow takes off the rotor of a VTOL it hits. */
  destroysRotor?: boolean;
}): IGameState {
  let currentState = options.state;
  for (const [i, cluster] of options.clusters.entries()) {
    const native = applyNativeMeleeDamage(options, currentState, cluster);
    if (native) {
      currentState = native;
      continue;
    }
    const unit = entryAt(currentState.units, options.unitId);
    const { location, edge } =
      i === 0 && options.firstHitLocation
        ? { location: options.firstHitLocation, edge: options.firstHitEdge }
        : rollMeleeHitLocation(options.hitTable, {
            defender: unit,
            turn: currentState.turn,
            d6Roller: options.d6Roller,
            arc: options.hitArc,
          });
    if (edge) {
      currentState = {
        ...currentState,
        units: {
          ...currentState.units,
          [options.unitId]: {
            ...unit,
            edgePointsRemaining: edge.edgePointsRemaining,
          },
        },
      };
    }
    const spiked = applySpikeRetaliation(
      { ...options, state: currentState },
      location,
      cluster,
    );
    currentState = applyPhysicalDamage({
      edge,
      state: spiked.state,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      hitLocation: location,
      damage: spiked.damage,
      d6Roller: options.d6Roller,
      optionalRules: options.optionalRules,
      manifestsByUnit: options.manifestsByUnit,
      ...(options.sourceUnitId !== undefined
        ? { sourceUnitId: options.sourceUnitId }
        : {}),
    });
  }
  return currentState;
}

export interface ISpikedCluster {
  readonly attackType: PhysicalAttackType;
  /** The unit that struck, or that a charger ran into. */
  readonly otherId: string;
  readonly limb?: PhysicalAttackLimb;
}

/**
 * What the spikes of the struck unit do before a cluster reaches it: damage to
 * the other unit, and the damage left over.
 */
export function applySpikeRetaliation(
  options: {
    state: IGameState;
    events: IGameEvent[];
    gameId: string;
    unitId: string;
    spikes?: ISpikedCluster;
    d6Roller: () => number;
    optionalRules?: readonly string[];
    manifestsByUnit?: Map<string, CriticalSlotManifest>;
  },
  location: CombatLocation,
  damage: number,
): { readonly state: IGameState; readonly damage: number } {
  const { spikes, manifestsByUnit, unitId } = options;
  let { state } = options;
  if (!spikes) return { state, damage };
  const manifest = (id: string): CriticalSlotManifest | undefined =>
    manifestsByUnit?.get(id) ?? state.units[id]?.criticalSlotManifest;
  const blow = spikedBlow({
    attackType: spikes.attackType,
    wearer: manifest(unitId),
    location,
    damage,
    striker: manifest(spikes.otherId),
    limb: spikes.limb,
  });
  for (const hurt of blow.retaliation) {
    state = applyPhysicalDamage({
      state,
      events: options.events,
      gameId: options.gameId,
      unitId: spikes.otherId,
      sourceUnitId: unitId,
      hitLocation: hurt.location,
      damage: hurt.damage,
      // No impact to the armor: a HitData without a kind (:16415-16445).
      hitKind: null,
      d6Roller: options.d6Roller,
      optionalRules: options.optionalRules,
      manifestsByUnit,
    });
  }
  return { state, damage: blow.damage };
}

/** Damage to a unit that is not a 'Mech, or undefined for one that is. */
function applyNativeMeleeDamage(
  options: Omit<Parameters<typeof applyPhysicalDamageClusters>[0], 'state'>,
  state: IGameState,
  damage: number,
): IGameState | undefined {
  const { events, unitId } = options;
  const targetState = state.units[unitId];
  if (!targetState || !hasNativeHitTable(targetState)) return undefined;
  if (targetState.destroyed) return state;
  const attackerId = options.sourceUnitId ?? unitId;
  const opening = events[0];
  const resolved = resolveNativeMeleeHitEvents({
    gameId: options.gameId,
    turn: state.turn,
    history: events,
    roster:
      opening?.type === GameEventType.GameCreated
        ? (opening.payload as IGameCreatedPayload).units
        : undefined,
    attackerId,
    attackerPosition: state.units[attackerId]?.position,
    targetState,
    damage,
    hitArc: options.hitArc ?? FiringArc.Front,
    d6Roller: options.d6Roller,
    grid: options.grid,
    lance: options.lance,
    gas: options.gas,
    destroysRotor: options.destroysRotor,
  });
  return resolved
    ? applyNativeRunnerEvents(state, events, resolved)
    : undefined;
}

export function applyPhysicalCriticalHits(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  locations: readonly CombatLocation[];
  /** Omitted preserves existing forced-single callers; true rolls the table. */
  rollNumber?: boolean;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  sourceUnitId?: string;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  criticalHitModifier?: number;
}): IGameState {
  let currentState = options.state;

  for (const location of options.locations) {
    const unitBefore = currentState.units[options.unitId];
    if (!unitBefore || unitBefore.destroyed) continue;

    const kept = options.rollNumber
      ? options.manifestsByUnit?.get(options.unitId)
      : getOrSeedPhysicalCriticalManifest(
          options.manifestsByUnit,
          options.unitId,
        );
    if (!kept && !options.rollNumber) continue;
    const manifest = criticalSlotsNow(unitBefore, kept);

    const criticalResult = resolveCriticalHits(
      options.unitId,
      location,
      manifest,
      unitBefore.componentDamage ?? buildDefaultComponentDamageState(),
      options.d6Roller,
      options.rollNumber ? undefined : 1,
      undefined,
      {
        optionalRules: options.optionalRules,
        pilotAbilities: unitBefore.abilities,
        edgePointsRemaining: unitBefore.edgePointsRemaining,
        turn: currentState.turn,
        unitId: options.unitId,
        criticalHitModifier: options.criticalHitModifier,
      },
    );

    options.manifestsByUnit?.set(
      options.unitId,
      criticalResult.updatedManifest,
    );

    const eventStart = options.events.length;
    emitPhysicalCriticalEvents({
      events: options.events,
      gameId: options.gameId,
      turn: currentState.turn,
      attackerId: options.sourceUnitId ?? options.unitId,
      targetId: options.unitId,
      critEvents: criticalResult.events,
      targetPilotingSkill: unitBefore.piloting,
    });
    if (options.rollNumber) {
      const resolvedEvents = retainPhysicalCriticalPayloads(
        options.events.slice(eventStart),
        criticalResult.events,
      );
      options.events.splice(
        eventStart,
        resolvedEvents.length,
        ...resolvedEvents,
      );
      options.events.push(
        ...physicalCriticalLocationEvents({
          gameId: options.gameId,
          sequence: options.events.length,
          turn: currentState.turn,
          unitId: options.unitId,
          location,
          result: criticalResult,
        }),
      );
      if (criticalResult.unitDestroyed && criticalResult.destructionCause) {
        options.events.push(
          createUnitDestroyedEvent(
            options.gameId,
            options.events.length,
            currentState.turn,
            GamePhase.PhysicalAttack,
            options.unitId,
            criticalResult.destructionCause,
          ),
        );
      }
      currentState = options.events
        .slice(eventStart)
        .reduce(applyEvent, currentState);
      currentState = explodeAmmunition(
        { ...options, state: currentState },
        criticalResult.events,
      );
      continue;
    }

    let unitAfterCritical: IUnitGameState = {
      ...unitBefore,
      componentDamage: criticalResult.updatedComponentDamage,
      ...(criticalResult.edgePointsRemaining !== undefined
        ? { edgePointsRemaining: criticalResult.edgePointsRemaining }
        : {}),
    };
    unitAfterCritical = applyPhysicalEquipmentCriticalEvents(
      unitAfterCritical,
      criticalResult.events,
    );

    currentState = {
      ...currentState,
      units: {
        ...currentState.units,
        [options.unitId]: unitAfterCritical,
      },
    };
    currentState = explodeAmmunition(
      {
        ...options,
        state: applyCriticalPSRTriggers(currentState, criticalResult.events),
      },
      criticalResult.events,
    );
  }

  return currentState;
}

/** Explode the ammunition these criticals hit, and report a unit it destroys. */
function explodeAmmunition(
  options: Omit<
    Parameters<typeof applyPhysicalAmmoExplosions>[0],
    'criticalEvents'
  >,
  criticalEvents: ICriticalResolutionResult['events'],
): IGameState {
  const { events, gameId, sourceUnitId, state, unitId } = options;
  const after = applyPhysicalAmmoExplosions({ ...options, criticalEvents });
  const unit = entryAt(after.units, unitId);
  if (unit.destroyed && !entryAt(state.units, unitId).destroyed) {
    appendUnitDestroyedEvent({
      events,
      gameId,
      turn: state.turn,
      phase: GamePhase.PhysicalAttack,
      unitId,
      cause: unit.destructionCause ?? 'ammo_explosion',
      actorId: sourceUnitId ?? unitId,
      ...(sourceUnitId !== undefined && sourceUnitId !== unitId
        ? { killerUnitId: sourceUnitId }
        : {}),
    });
  }
  return after;
}

export function applyDfaAttackerLegDamage(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  clusters: readonly number[];
  d6Roller: () => number;
  optionalRules?: readonly string[];
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}): IGameState {
  const attacker = options.state.units[options.unitId];
  return options.clusters.reduce((nextState, clusterDamage) => {
    const leg = determineDfaAttackerLegLocation(options.d6Roller, {
      isTripod: attacker?.isTripod,
      isQuad: attacker?.isQuad,
    });
    return applyPhysicalDamage({
      state: nextState,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      hitLocation: leg,
      damage: clusterDamage,
      d6Roller: options.d6Roller,
      optionalRules: options.optionalRules,
      manifestsByUnit: options.manifestsByUnit,
    });
  }, options.state);
}
