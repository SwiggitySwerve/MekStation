import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import { itemAt } from '@/utils/indexed';

import type {
  CombatLocation,
  CriticalSlotManifest,
  ICriticalEdgeOptions,
  ICriticalHitDeterminationResult,
  ICriticalSlotEntry,
} from './types';

import { type D6Roller, roll2d6 } from '../hitLocation';
import { createEdgeState, resolveEdgeBattleMechTrigger } from '../spaModifiers';
import { isSlotCriticalEffectCandidate } from './resolverState';

const CRITICAL_EXPLOSION_EDGE_TRIGGER = 'edge_when_explosion' as const;

interface ICriticalSlotSelectionResult {
  readonly slot: ICriticalSlotEntry | null;
  readonly edgePointsRemaining?: number;
}

/** An IndustrialMech's torso takes four criticals on a modified 14 or more
 * (MegaMek 48fcb2f64 TWGameManager.java:23403-23406). */
export function rollCriticalHits(
  location: CombatLocation,
  diceRoller: D6Roller,
  modifier = 0,
  isIndustrial = false,
): ICriticalHitDeterminationResult {
  const roll = roll2d6(diceRoller);
  const modifiedTotal = roll.total + modifier;

  if (modifiedTotal <= 7) {
    return {
      roll,
      criticalHits: 0,
      limbBlownOff: false,
      headDestroyed: false,
    };
  }

  if (modifiedTotal <= 9) {
    return {
      roll,
      criticalHits: 1,
      limbBlownOff: false,
      headDestroyed: false,
    };
  }

  if (modifiedTotal <= 11) {
    return {
      roll,
      criticalHits: 2,
      limbBlownOff: false,
      headDestroyed: false,
    };
  }

  const isLimb =
    location === 'left_arm' ||
    location === 'right_arm' ||
    location === 'left_leg' ||
    location === 'right_leg' ||
    location === 'center_leg';
  const isHead = location === 'head';

  if (isLimb) {
    return {
      roll,
      criticalHits: 0,
      limbBlownOff: true,
      headDestroyed: false,
    };
  }

  if (isHead) {
    return {
      roll,
      criticalHits: 0,
      limbBlownOff: false,
      headDestroyed: true,
    };
  }

  return {
    roll,
    criticalHits: isIndustrial && modifiedTotal >= 14 ? 4 : 3,
    limbBlownOff: false,
    headDestroyed: false,
  };
}

export function selectCriticalSlot(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  diceRoller: D6Roller,
): ICriticalSlotEntry | null {
  return selectCriticalSlotWithEdge(manifest, location, diceRoller).slot;
}

export function selectCriticalSlotWithEdge(
  manifest: CriticalSlotManifest,
  location: CombatLocation,
  diceRoller: D6Roller,
  edgeOptions: ICriticalEdgeOptions = {},
): ICriticalSlotSelectionResult {
  const normalizedLocation = getFrontCombatLocation(location);
  const slots = manifest[normalizedLocation];
  if (!slots || slots.length === 0) return { slot: null };

  if (!slots.some(isSlotCriticalEffectCandidate)) return { slot: null };

  const firstSlot = selectSlotFromLocation(
    slots,
    diceRoller,
    isSlotCriticalEffectCandidate,
  );
  if (!firstSlot) return { slot: null };
  // TWGameManager.java:23522-23536: only with another slot the roll could find.
  if (
    !isExplosiveCriticalSlot(firstSlot) ||
    slots.filter(isSlotCriticalEffectCandidate).length < 2
  ) {
    return { slot: firstSlot };
  }

  const edgePointsRemaining = edgeOptions.edgePointsRemaining ?? 0;
  const edgeResolution = resolveEdgeBattleMechTrigger({
    trigger: CRITICAL_EXPLOSION_EDGE_TRIGGER,
    edgeState:
      edgePointsRemaining > 0
        ? createEdgeState(edgePointsRemaining)
        : undefined,
    pilotAbilities: edgeOptions.pilotAbilities ?? [],
    shouldTrigger: true,
    turn: edgeOptions.turn ?? 0,
    unitId: edgeOptions.unitId ?? 'unknown-unit',
    description: `Critical explosion slot reroll: ${firstSlot.componentName}`,
  });

  if (!edgeResolution.used) {
    return { slot: firstSlot };
  }

  // The new roll is among all the slots, so it can find the same one again.
  return {
    slot: selectSlotFromLocation(
      slots,
      diceRoller,
      isSlotCriticalEffectCandidate,
    ),
    edgePointsRemaining: edgeResolution.edgePointsRemaining,
  };
}

/** One candidate at random, from pairs of dice. */
export function selectSlotFromLocation<T>(
  slots: readonly T[],
  diceRoller: D6Roller,
  isCandidate: (slot: T) => boolean,
): T | null {
  if (slots.length === 0) return null;

  const fairBucketSize = Math.floor(36 / slots.length) * slots.length;
  const maxAttempts = Math.max(72, slots.length * 12);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rollValue = rollUniformD6PairValue(diceRoller);
    if (fairBucketSize > 0 && rollValue >= fairBucketSize) {
      continue;
    }

    const index = rollValue % slots.length;
    const slot = itemAt(slots, index);
    if (isCandidate(slot)) {
      return slot;
    }
  }

  return slots.find(isCandidate) ?? null;
}

function rollUniformD6PairValue(diceRoller: D6Roller): number {
  const first = normalizeD6(diceRoller());
  const second = normalizeD6(diceRoller());
  return (first - 1) * 6 + (second - 1);
}

function normalizeD6(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(6, Math.trunc(value)));
}

function isExplosiveCriticalSlot(slot: ICriticalSlotEntry): boolean {
  return (
    slot.componentType === 'ammo' ||
    (slot.explosionDamage !== undefined && slot.explosionDamage > 0)
  );
}
