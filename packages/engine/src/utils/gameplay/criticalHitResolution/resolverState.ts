import { CriticalEffectType } from '@/types/gameplay';
import {
  getFrontCombatLocation,
  getTransferCombatLocation,
} from '@/types/gameplay/CombatLocationHelpers';
import {
  isReactiveArmorSlotName,
  isUnhittableSlotName,
} from '@/utils/equipment/unhittableSlots';

import type { ICriticalRollTarget } from './criticalRollModifier';
import type {
  CombatLocation,
  CriticalHitEvent,
  CriticalSlotManifest,
  IComponentDamageState,
  ICriticalEdgeOptions,
  ICriticalHitApplicationResult,
  ICriticalResolutionResult,
  ICriticalSlotEntry,
} from './types';

type DestructionCause = 'engine_destroyed' | 'pilot_death';

export interface ICriticalResolutionState {
  readonly hits: ICriticalHitApplicationResult[];
  readonly allEvents: CriticalHitEvent[];
  currentDamage: IComponentDamageState;
  currentManifest: CriticalSlotManifest;
  currentEdgePointsRemaining?: number;
  unitDestroyed: boolean;
  destructionCause?: DestructionCause;
}

export function createResolutionState(options: {
  readonly manifest: CriticalSlotManifest;
  readonly componentDamage: IComponentDamageState;
  readonly edgeOptions: ICriticalEdgeOptions;
}): ICriticalResolutionState {
  return {
    hits: [],
    allEvents: [],
    currentDamage: options.componentDamage,
    currentManifest: { ...options.manifest },
    currentEdgePointsRemaining: options.edgeOptions.edgePointsRemaining,
    unitDestroyed: false,
  };
}

export function applyCriticalResultToState(
  state: ICriticalResolutionState,
  result: ICriticalHitApplicationResult,
  edgePointsAfterSelection?: number,
): void {
  state.hits.push(result);
  state.allEvents.push(
    ...applyEdgePointsToEvents(result, edgePointsAfterSelection),
  );
  state.currentDamage = result.updatedComponentDamage;
  trackDestructionEvents(state, result.events);
}

export function markResolvedSlotDestroyed(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  slot: ICriticalSlotEntry,
  result: ICriticalHitApplicationResult,
): CriticalSlotManifest {
  const linkedCriticalWeaponId = getLinkedCriticalWeaponId(result);
  const slotDestroyed = result.slotDestroyed !== false;
  return updateLocationSlots(manifest, location, (candidate) => {
    // One charge explodes once: a second critical of the same roll on the
    // PPC or its capacitor finds it spent.
    const spent =
      slot.chargedCapacitor !== undefined &&
      candidate.chargedCapacitor === slot.chargedCapacitor
        ? { ...candidate, explosionDamage: undefined }
        : candidate;
    return candidate.slotIndex === slot.slotIndex ||
      (linkedCriticalWeaponId !== undefined &&
        candidate.weaponId === linkedCriticalWeaponId)
      ? { ...spent, destroyed: slotDestroyed }
      : spent;
  });
}

export function markLocationSlotsDestroyed(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
): CriticalSlotManifest {
  return updateLocationSlots(manifest, location, (slot) => ({
    ...slot,
    destroyed: true,
  }));
}

export function getSlotsForLocation(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
): readonly ICriticalSlotEntry[] {
  return manifest[getFrontCombatLocation(location)] ?? [];
}

/** What the slot holds still works. */
export function isSlotIntact(slot: ICriticalSlotEntry): boolean {
  return !slot.destroyed && slot.missing !== true && slot.breached !== true;
}

/** A critical hit can still find this slot (CriticalSlot.java:163). */
export function isSlotHittable(slot: ICriticalSlotEntry): boolean {
  return isSlotIntact(slot) && !isUnhittableSlotName(slot.componentName);
}

/**
 * Where a critical hit on `location` lands: there, or in the next location
 * inward as long as every slot was gone before this phase or can never be hit
 * (Entity.java:6278, TWGameManager.java:23436-23465). Reactive armor stops it
 * where it struck, while that location has armor, but not further inward. Null when it lands in a location lost in this
 * very phase, where no slot is left. Chosen once for all hits of a roll.
 */
export function criticalHitLocation(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  unit: Pick<ICriticalEdgeOptions, 'destroyedLocations' | 'lostThisPhase'> & {
    readonly target: Pick<ICriticalRollTarget, 'armor'>;
  },
): CombatLocation | null {
  const front = getFrontCombatLocation(location);
  const slots = getSlotsForLocation(manifest, location);
  const inward = getTransferCombatLocation(location);
  const lost = unit.destroyedLocations?.includes(front) === true;
  const passesOn =
    inward !== null &&
    slots.every(
      ({ componentName, destroyed }) =>
        isUnhittableSlotName(componentName) ||
        ((destroyed || lost) && !unit.lostThisPhase?.(front)),
    ) &&
    !(
      (unit.target.armor[front] ?? 0) > 0 &&
      slots.some(({ componentName }) => isReactiveArmorSlotName(componentName))
    );
  if (passesOn)
    return criticalHitLocation(manifest, inward, {
      ...unit,
      target: { armor: {} },
    });
  return lost ? null : location;
}

/**
 * The damage of exploding Reactive armor, in order: the location's front armor,
 * a torso's rear armor and one more point (TWGameManager.java:23552-23570).
 */
export function reactiveArmorBlast(
  armor: Readonly<Partial<Record<string, number>>>,
  location: string,
): readonly { location: CombatLocation; damage: number }[] {
  const front = getFrontCombatLocation(location as CombatLocation);
  const rear = `${front}_rear` as CombatLocation;
  return [
    { location: front, damage: armor[front] ?? 0 },
    { location: rear, damage: armor[rear] ?? 0 },
    { location: front, damage: 1 },
  ].filter(({ damage }) => damage > 0);
}

export function createResolutionResult(
  state: ICriticalResolutionState,
  flags: {
    readonly locationBlownOff: boolean;
    readonly headDestroyed: boolean;
  },
): ICriticalResolutionResult {
  return {
    hits: state.hits,
    events: state.allEvents,
    updatedManifest: state.currentManifest,
    updatedComponentDamage: state.currentDamage,
    edgePointsRemaining: state.currentEdgePointsRemaining,
    locationBlownOff: flags.locationBlownOff,
    headDestroyed: flags.headDestroyed,
    unitDestroyed: state.unitDestroyed,
    destructionCause: state.destructionCause,
  };
}

function applyEdgePointsToEvents(
  result: ICriticalHitApplicationResult,
  edgePointsAfterSelection?: number,
): readonly CriticalHitEvent[] {
  if (edgePointsAfterSelection === undefined) {
    return result.events;
  }

  return result.events.map((event) =>
    event.type === 'critical_hit_resolved'
      ? {
          ...event,
          payload: {
            ...event.payload,
            edgePointsRemaining: edgePointsAfterSelection,
          },
        }
      : event,
  );
}

function trackDestructionEvents(
  state: ICriticalResolutionState,
  events: readonly CriticalHitEvent[],
): void {
  // Pilot death comes last, so it wins over an engine loss in the same batch.
  for (const cause of ['engine_destroyed', 'pilot_death'] as const) {
    const lost = events.some(
      (event) =>
        event.type === 'unit_destroyed' && event.payload.cause === cause,
    );
    if (lost) {
      state.unitDestroyed = true;
      state.destructionCause = cause;
    }
  }
}

function getLinkedCriticalWeaponId(
  result: ICriticalHitApplicationResult,
): string | undefined {
  if (result.effect.type !== CriticalEffectType.WeaponDestroyed) {
    return undefined;
  }

  return result.events.find((event) => event.type === 'critical_hit_resolved')
    ?.payload.linkedCriticalWeaponId;
}

function updateLocationSlots(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  update: (slot: ICriticalSlotEntry) => ICriticalSlotEntry,
): CriticalSlotManifest {
  const normalizedLoc = getFrontCombatLocation(location);
  const slots = manifest[normalizedLoc] ?? [];
  return {
    ...manifest,
    [normalizedLoc]: slots.map(update),
  };
}
