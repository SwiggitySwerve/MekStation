/**
 * Per-phase reactive AMS shot budget, prior-use counting, and double-firing
 * prevention helpers (sub-module of `amsEligibility.ts`).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `MissileWeaponHandler.java:511-513,591-616`
 * - `MRMSaturationHandler.java:238-255`
 * - `Entity.java:8500-8539`
 */

import type {
  IAMSInterceptionPayload,
  IAttackDeclaredPayload,
  IGameEvent,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

const PLAYTEST_3_AMS_OPTIONAL_RULES: ReadonlySet<string> = new Set([
  'playtest_3',
  'playtest-3',
  'playtest3',
  'tacops_playtest_3',
]);

function hasPlaytest3AMSRule(
  optionalRules: readonly string[] | undefined,
): boolean {
  return (
    optionalRules?.some((rule) =>
      PLAYTEST_3_AMS_OPTIONAL_RULES.has(rule.toLowerCase()),
    ) ?? false
  );
}

/**
 * Maximum reactive interceptions per weapon phase for one AMS mount:
 * - Authored `amsMultiUse: true`: unlimited (bounded by usable ammo).
 * - `PLAYTEST_3` (`getAMSMultiShot`): 2 shots (`MissileWeaponHandler.java:597-608`).
 * - Standard Total Warfare: 1 shot (`MissileWeaponHandler.java:592-595`).
 */
export function amsMaxShotsPerPhase(
  mount: { readonly amsMultiUse?: boolean },
  optionalRules: readonly string[] | undefined,
): number {
  if (mount.amsMultiUse === true) {
    return Number.POSITIVE_INFINITY;
  }
  if (hasPlaytest3AMSRule(optionalRules)) {
    return 2;
  }
  return 1;
}

function countWeaponOccurrences(
  weaponIds: readonly string[] | undefined,
  weaponId: string,
): number {
  if (!weaponIds || weaponIds.length === 0) return 0;
  let count = 0;
  for (const id of weaponIds) {
    if (id === weaponId) count += 1;
  }
  return count;
}

function countSameTurnAMSInterceptions(
  events: readonly IGameEvent[] | undefined,
  turn: number | undefined,
  defenderId: string | undefined,
  amsWeaponId: string,
): number {
  if (!events || turn === undefined || defenderId === undefined) return 0;
  let count = 0;
  for (const event of events) {
    if (event.turn !== turn || event.type !== GameEventType.AMSInterception) {
      continue;
    }
    const payload = event.payload as IAMSInterceptionPayload;
    if (
      payload.defenderId === defenderId &&
      payload.amsWeaponId === amsWeaponId
    ) {
      count += 1;
    }
  }
  return count;
}

function countSameTurnDeclaredAMSSelections(
  events: readonly IGameEvent[] | undefined,
  turn: number | undefined,
  defenderId: string | undefined,
  amsWeaponId: string,
): number {
  if (!events || turn === undefined || defenderId === undefined) return 0;
  let count = 0;
  for (const event of events) {
    if (event.turn !== turn || event.type !== GameEventType.AttackDeclared) {
      continue;
    }
    const payload = event.payload as IAttackDeclaredPayload;
    if (payload.targetId !== defenderId || !payload.selectedAMSWeaponIds) {
      continue;
    }
    for (const selectedId of Object.values(payload.selectedAMSWeaponIds)) {
      if (selectedId === amsWeaponId) count += 1;
    }
  }
  return count;
}

/**
 * Counts prior weapon-phase uses without double-counting mirrored sources
 * (`weaponsFiredThisTurn`, `unavailableWeaponIds`, `AMSInterception`).
 */
export function countPriorAMSUsesThisTurn(input: {
  readonly weaponId: string;
  readonly weaponsFiredThisTurn?: readonly string[];
  readonly unavailableWeaponIds?: readonly string[];
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly defenderId?: string;
  readonly includeDeclaredSelections?: boolean;
  readonly extraReservedCount?: number;
}): number {
  const fromFired = countWeaponOccurrences(
    input.weaponsFiredThisTurn,
    input.weaponId,
  );
  const fromUnavailable = countWeaponOccurrences(
    input.unavailableWeaponIds,
    input.weaponId,
  );
  const fromInterceptions = countSameTurnAMSInterceptions(
    input.events,
    input.turn,
    input.defenderId,
    input.weaponId,
  );
  const fromDeclared =
    input.includeDeclaredSelections === true
      ? countSameTurnDeclaredAMSSelections(
          input.events,
          input.turn,
          input.defenderId,
          input.weaponId,
        )
      : 0;

  return (
    Math.max(fromFired, fromUnavailable, fromInterceptions, fromDeclared) +
    (input.extraReservedCount ?? 0)
  );
}

export function hasAMSRemainingShotBudget(input: {
  readonly mount: { readonly amsMultiUse?: boolean };
  readonly optionalRules: readonly string[] | undefined;
  readonly priorUsesThisTurn: number;
}): boolean {
  return (
    input.priorUsesThisTurn <
    amsMaxShotsPerPhase(input.mount, input.optionalRules)
  );
}

/**
 * Prevents double-firing/double-charging AMS on the same incoming missile
 * attack (MegaMek `MissileWeaponHandler.java:511-513`).
 */
export function hasAlreadyInterceptedIncomingAttack(input: {
  readonly events: readonly IGameEvent[];
  readonly turn: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly incomingWeaponId: string;
}): boolean {
  let startIndex = 0;
  for (let i = input.events.length - 1; i >= 0; i -= 1) {
    const event = input.events[i];
    if (
      event.turn === input.turn &&
      event.type === GameEventType.AttackDeclared
    ) {
      const payload = event.payload as IAttackDeclaredPayload;
      if (
        payload.attackerId === input.attackerId &&
        payload.targetId === input.targetId &&
        payload.weapons.includes(input.incomingWeaponId)
      ) {
        startIndex = i + 1;
        break;
      }
    }
  }

  for (let i = startIndex; i < input.events.length; i += 1) {
    const event = input.events[i];
    if (
      event.turn !== input.turn ||
      event.type !== GameEventType.AMSInterception
    ) {
      continue;
    }
    const payload = event.payload as IAMSInterceptionPayload;
    if (
      payload.attackerId === input.attackerId &&
      payload.targetId === input.targetId &&
      payload.incomingWeaponId === input.incomingWeaponId
    ) {
      return true;
    }
  }

  return false;
}
