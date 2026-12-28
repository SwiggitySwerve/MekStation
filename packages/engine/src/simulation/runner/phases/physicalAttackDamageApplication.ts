import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';

import {
  type CombatLocation,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { isReactiveArmorSlotName } from '@/utils/equipment/unhittableSlots';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import {
  type CriticalHitEvent,
  type CriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution';
import { lostThisPhase } from '@/utils/gameplay/criticalHitResolution/phaseLosses';
import { reactiveArmorBlast } from '@/utils/gameplay/criticalHitResolution/resolverState';
import {
  phaseDamageField,
  phaseDamageOf,
  resolveDamage,
  resolveInternalDamage,
} from '@/utils/gameplay/damage';
import { mountJamRoll } from '@/utils/gameplay/directionalTorsoMounts';
import {
  applyPhysicalEquipmentCriticalEvents,
  physicalEquipmentLifecycleEventsFromManifest,
} from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';
import { criticalSlotsNow } from '@/utils/gameplay/weaponExplosion';
import { entryAt } from '@/utils/indexed';

import {
  applyDamageResultToState,
  buildDamageState,
} from '../SimulationRunnerState';
import { rollMountJam } from './mountJam';
import { emitNeuralFeedbackPilotEvent } from './neuralFeedbackEvents';
import { appendUnitDestroyedEvent, createGameEvent } from './utils';
import {
  applyCritAmmoExplosions,
  applyDumpingAmmoExplosions,
} from './weaponAttackAmmoExplosions';
import { emitCritEvents } from './weaponAttackCriticalEvents';
import { createWeaponAttackManifestResolver } from './weaponAttackManifest';
import { applyCriticalPSRTriggers } from './weaponAttackPsrTriggers';

interface IApplyPhysicalDamageOptions {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  hitLocation: CombatLocation;
  damage: number;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  sourceUnitId?: string;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  /** What the armor takes the hit for; an impact when left out. */
  hitKind?: 'physical' | null;
  /** Straight to the structure, past the armor. */
  internal?: boolean;
  criticalHitModifier?: number;
  /** An Edge reroll that moved the damage to `hitLocation`. */
  edge?: IHitLocationEdgeSpend;
  /** The physical phase when left out. */
  phase?: GamePhase;
}

const phaseOf = (options: { phase?: GamePhase }): GamePhase =>
  options.phase ?? GamePhase.PhysicalAttack;

type PhysicalDamageResult = ReturnType<typeof resolveDamage>;

function resolvePhysicalDamageResult(
  options: IApplyPhysicalDamageOptions & {
    unitBefore: IUnitGameState;
    manifest?: CriticalSlotManifest;
  },
): PhysicalDamageResult {
  const damageState = buildDamageState(
    options.unitBefore,
    options.state.phase,
    options.sourceUnitId === options.unitId || !options.sourceUnitId
      ? undefined
      : options.state.units[options.sourceUnitId]?.position,
  );
  const resolve = options.internal ? resolveInternalDamage : resolveDamage;
  return resolve(
    options.manifest === undefined
      ? damageState
      : {
          ...damageState,
          turn: options.state.turn,
          criticalContext: {
            unitId: options.unitId,
            manifest: options.manifest,
            componentDamage:
              options.unitBefore.componentDamage ??
              buildDefaultComponentDamageState(),
            optionalRules: options.optionalRules,
            criticalHitModifier: options.criticalHitModifier,
            gyroType: options.unitBefore.gyroType,
            lostThisPhase: lostThisPhase(
              options.events,
              options.unitId,
              options.state.turn,
              phaseOf(options),
            ),
          },
        },
    options.hitLocation,
    options.damage,
    options.d6Roller,
    {
      hitKind:
        options.hitKind === undefined
          ? 'physical'
          : (options.hitKind ?? undefined),
      shields: true,
    },
  );
}

function mergePhysicalCriticalEvents(options: {
  unitBefore: IUnitGameState;
  manifest?: CriticalSlotManifest;
  damageCriticalEvents?: readonly CriticalHitEvent[];
}): readonly CriticalHitEvent[] {
  const sourceLifecycleEvents = physicalEquipmentLifecycleEventsFromManifest({
    unit: options.unitBefore,
    manifest: options.manifest,
  });
  return [...sourceLifecycleEvents, ...(options.damageCriticalEvents ?? [])];
}

function applyPhysicalCriticalStateEffects(options: {
  state: IGameState;
  unitId: string;
  criticalEvents: readonly CriticalHitEvent[];
  damageCriticalEvents?: readonly CriticalHitEvent[];
}): IGameState {
  if (options.criticalEvents.length === 0) return options.state;

  let nextState = options.state;
  const unitBeforeEquipmentEvents = entryAt(nextState.units, options.unitId);
  const unitAfterEquipmentEvents = applyPhysicalEquipmentCriticalEvents(
    unitBeforeEquipmentEvents,
    options.criticalEvents,
  );
  if (unitAfterEquipmentEvents !== unitBeforeEquipmentEvents) {
    nextState = {
      ...nextState,
      units: {
        ...nextState.units,
        [options.unitId]: unitAfterEquipmentEvents,
      },
    };
  }
  return options.damageCriticalEvents
    ? applyCriticalPSRTriggers(nextState, options.damageCriticalEvents)
    : nextState;
}

function emitPhysicalDamageAppliedEvents(options: {
  phase?: GamePhase;
  events: IGameEvent[];
  gameId: string;
  nextState: IGameState;
  unitId: string;
  sourceUnitId?: string;
  damageResult: PhysicalDamageResult;
  edge?: IHitLocationEdgeSpend;
  jam?: ReturnType<typeof mountJamRoll>;
}): void {
  for (const [
    index,
    locationDamage,
  ] of options.damageResult.result.locationDamages.entries()) {
    options.events.push(
      createGameEvent(
        options.gameId,
        options.events.length,
        GameEventType.DamageApplied,
        options.nextState.turn,
        phaseOf(options),
        {
          unitId: options.unitId,
          location: locationDamage.location,
          damage: locationDamage.damage,
          ...phaseDamageField(locationDamage),
          armorRemaining: locationDamage.armorRemaining,
          structureRemaining: locationDamage.structureRemaining,
          locationDestroyed: locationDamage.destroyed,
          ...(options.sourceUnitId !== undefined
            ? { sourceUnitId: options.sourceUnitId }
            : {}),
          ...(index === 0 ? { ...options.edge, ...options.jam } : {}),
        },
        options.sourceUnitId ?? options.unitId,
      ),
    );
  }
}

function emitPhysicalUnitDestroyedEvent(options: {
  phase?: GamePhase;
  events: IGameEvent[];
  gameId: string;
  nextState: IGameState;
  unitBefore: IUnitGameState;
  unitId: string;
  sourceUnitId?: string;
  damageResult: PhysicalDamageResult;
}): void {
  const unitAfter = entryAt(options.nextState.units, options.unitId);
  if (!unitAfter.destroyed || options.unitBefore.destroyed) return;

  appendUnitDestroyedEvent({
    events: options.events,
    gameId: options.gameId,
    turn: options.nextState.turn,
    phase: phaseOf(options),
    unitId: options.unitId,
    cause:
      options.damageResult.result.destructionCause ??
      unitAfter.destructionCause ??
      'damage',
    actorId: options.sourceUnitId ?? options.unitId,
    ...(options.sourceUnitId !== undefined &&
    options.sourceUnitId !== options.unitId
      ? { killerUnitId: options.sourceUnitId }
      : {}),
  });
}

/** Ammunition a physical critical hit explodes, as a weapon's does. */
export function applyPhysicalAmmoExplosions(
  options: Omit<IApplyPhysicalDamageOptions, 'damage' | 'hitLocation'> & {
    criticalEvents: readonly CriticalHitEvent[] | undefined;
  },
): IGameState {
  return applyCritAmmoExplosions({
    ...options,
    currentState: options.state,
    targetId: options.unitId,
    unitId: options.sourceUnitId ?? options.unitId,
    damageResult: { criticalEvents: options.criticalEvents },
    critUnitDestroyed: false,
    critDestructionCause: undefined,
    phase: phaseOf(options),
  }).currentState;
}

export function applyPhysicalDamage(
  options: IApplyPhysicalDamageOptions,
): IGameState {
  const unitBefore = options.state.units[options.unitId];
  if (!unitBefore || unitBefore.destroyed) return options.state;

  // Undefined without a map: a default manifest would start rolling criticals.
  const kept =
    options.manifestsByUnit &&
    createWeaponAttackManifestResolver(options.manifestsByUnit)(options.unitId);
  const manifest = kept && criticalSlotsNow(unitBefore, kept);
  const damageResult = resolvePhysicalDamageResult({
    ...options,
    unitBefore,
    manifest,
  });
  if (options.manifestsByUnit && damageResult.manifest) {
    options.manifestsByUnit.set(options.unitId, damageResult.manifest);
  }

  const criticalEvents = mergePhysicalCriticalEvents({
    unitBefore,
    manifest,
    damageCriticalEvents: damageResult.criticalEvents,
  });
  let nextState = applyDamageResultToState(
    options.state,
    options.unitId,
    damageResult.state,
    damageResult.result,
    damageResult.componentDamage,
  );
  // Physical damage counts toward damageThisPhase like weapon damage does
  // (weaponAttackHitResolution.ts); the reducer's PhysicalAttackResolved
  // handler does the same. MegaMek: Entity.damageThisPhase is bumped by every
  // damage application (TWDamageManager).
  const damaged = entryAt(nextState.units, options.unitId);
  nextState = {
    ...nextState,
    units: {
      ...nextState.units,
      [options.unitId]: {
        ...damaged,
        damageThisPhase:
          (damaged.damageThisPhase ?? 0) +
          phaseDamageOf(damageResult.result.locationDamages, options.damage),
      },
    },
  };
  nextState = applyPhysicalCriticalStateEffects({
    state: nextState,
    unitId: options.unitId,
    criticalEvents,
    damageCriticalEvents: damageResult.criticalEvents,
  });

  const mount = rollMountJam(
    nextState,
    options.unitId,
    damageResult.result.locationDamages[0],
    options.d6Roller,
  );
  nextState = mount.state;
  emitPhysicalDamageAppliedEvents({
    ...options,
    nextState,
    damageResult,
    jam: mount.jam,
  });
  emitCritEvents({
    events: options.events,
    gameId: options.gameId,
    turn: nextState.turn,
    attackerId: options.sourceUnitId ?? options.unitId,
    targetId: options.unitId,
    critEvents: criticalEvents,
    targetPilotingSkill: unitBefore.piloting,
    phase: phaseOf(options),
  });
  nextState = applyPhysicalAmmoExplosions({
    ...options,
    state: nextState,
    criticalEvents: damageResult.criticalEvents,
  });
  nextState = applyDumpingAmmoExplosions(
    {
      ...options,
      targetId: options.unitId,
      unitId: options.sourceUnitId ?? options.unitId,
      phase: phaseOf(options),
    },
    nextState,
    damageResult.result.locationDamages.map(({ location }) => location),
  );
  emitNeuralFeedbackPilotEvent({
    events: options.events,
    gameId: options.gameId,
    turn: nextState.turn,
    attackerId: options.sourceUnitId ?? options.unitId,
    targetId: options.unitId,
    damageResult,
    target: entryAt(nextState.units, options.unitId),
    phase: phaseOf(options),
  });
  emitPhysicalUnitDestroyedEvent({
    ...options,
    nextState,
    unitBefore,
    damageResult,
  });

  return nextState;
}

/**
 * A critical hit on a Reactive armor slot sets the armor off: ordinary damage,
 * each part with its own events. Any other event leaves the state as it is.
 */
export function applyReactiveArmorCritical(
  context: Pick<
    IApplyPhysicalDamageOptions,
    | 'events'
    | 'gameId'
    | 'd6Roller'
    | 'optionalRules'
    | 'manifestsByUnit'
    | 'phase'
  > & { readonly targetId: string; readonly unitId: string },
  state: IGameState,
  event: CriticalHitEvent,
): IGameState {
  if (
    event.type !== 'critical_hit_resolved' ||
    !isReactiveArmorSlotName(event.payload.componentName)
  )
    return state;
  const { targetId } = context;
  const { armor } = entryAt(state.units, targetId);
  return reactiveArmorBlast(armor, event.payload.location).reduce(
    (current, hit) =>
      applyPhysicalDamage({
        ...context,
        state: current,
        unitId: targetId,
        sourceUnitId: context.unitId,
        hitLocation: hit.location,
        damage: hit.damage,
        hitKind: null,
        phase: context.phase ?? GamePhase.WeaponAttack,
      }),
    state,
  );
}
