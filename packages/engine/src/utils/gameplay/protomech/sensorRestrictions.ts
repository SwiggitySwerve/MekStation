/**
 * ProtoMech head sensor damage: effective hit count and the Long/Extreme
 * range block at two head criticals. Single owner for both rules.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - ProtoMek.java:178-179, 316-326: the head has 2 critical slots and
 *   `getCritsHit(LOC_HEAD)` counts hit slots, so hits never exceed 2.
 * - Entity.java:13871-13928: destroying the head marks both slots hit.
 * - Compute.java:2519-2526: +1 to-hit per head critical.
 * - Compute.java:1600-1650: without C3, Long, Extreme and LOS attacks are
 *   impossible at 2 head criticals. Short and Medium stay legal.
 *
 * @see ./sensorRestrictions.RULES.md
 */

import type { IComponentDamageState } from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

import { PROTO_CRITICAL_SLOTS } from './criticalHits';

/** Head critical slots on a ProtoMech (ProtoMek.NUM_OF_SLOTS[LOC_HEAD]). */
export const PROTOMECH_HEAD_SENSOR_SLOTS =
  PROTO_CRITICAL_SLOTS[ProtoLocation.HEAD];

const PROTOMECH_UNIT_TYPE_KEYS: ReadonlySet<string> = new Set([
  'protomech',
  'protomek',
]);

/**
 * Accepts an `IUnitGameState` or an `IAttackerState`. Sensor hits come from
 * `componentDamage.sensorHits` (game state) or `sensorHits` (attacker state).
 */
export interface IProtoSensorUnit {
  readonly unitType?: string;
  readonly combatStateKind?: string;
  readonly combatState?: { readonly kind: string };
  readonly sensorHits?: number;
  readonly componentDamage?: Pick<IComponentDamageState, 'sensorHits'>;
  readonly destroyedLocations?: readonly string[];
}

export function isProtoMechSensorUnit(
  unit: Pick<IProtoSensorUnit, 'unitType' | 'combatStateKind' | 'combatState'>,
): boolean {
  return (
    unit.combatStateKind === 'proto' ||
    unit.combatState?.kind === 'proto' ||
    PROTOMECH_UNIT_TYPE_KEYS.has(normalizedKey(unit.unitType))
  );
}

function rawSensorHits(unit: IProtoSensorUnit): number {
  return unit.componentDamage?.sensorHits ?? unit.sensorHits ?? 0;
}

function hasDestroyedProtoHead(unit: IProtoSensorUnit): boolean {
  return (unit.destroyedLocations ?? []).some(
    (location) => location === ProtoLocation.HEAD || location === 'head',
  );
}

/**
 * Sensor hits that drive the to-hit modifier and the range block.
 * ProtoMechs: head criticals, with a destroyed Head counting as both slots,
 * capped at 2. Other families: the recorded count, unchanged.
 */
export function effectiveSensorHits(unit: IProtoSensorUnit): number {
  const raw = rawSensorHits(unit);
  if (!isProtoMechSensorUnit(unit)) return raw;
  const hits = hasDestroyedProtoHead(unit) ? PROTOMECH_HEAD_SENSOR_SLOTS : raw;
  return Math.max(0, Math.min(PROTOMECH_HEAD_SENSOR_SLOTS, hits));
}

const BLOCK_REASONS: Partial<Record<RangeBracket, string>> = {
  [RangeBracket.Long]: 'No long range attacks with destroyed head sensors.',
  [RangeBracket.Extreme]:
    'No extreme range attacks with destroyed head sensors.',
};

/** MegaMek's message for a blocked bracket, or undefined if it never blocks. */
export function protoSensorRangeBlockReason(
  directBracket: RangeBracket,
): string | undefined {
  return BLOCK_REASONS[directBracket];
}

/**
 * True when a ProtoMech with destroyed head sensors cannot fire at the
 * weapon's own (direct) bracket. `usingC3` is true only when a C3 spotter
 * actually supplies a better bracket; indirect fire never uses C3, so pass
 * false for indirect attacks.
 */
export function protoSensorRangeBlocked(
  attacker: IProtoSensorUnit,
  directBracket: RangeBracket,
  usingC3 = false,
): boolean {
  return (
    !usingC3 &&
    protoSensorRangeBlockReason(directBracket) !== undefined &&
    hasDestroyedProtoSensors(attacker)
  );
}

export function hasDestroyedProtoSensors(attacker: IProtoSensorUnit): boolean {
  return (
    isProtoMechSensorUnit(attacker) &&
    effectiveSensorHits(attacker) >= PROTOMECH_HEAD_SENSOR_SLOTS
  );
}
