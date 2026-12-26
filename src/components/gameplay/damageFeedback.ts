/**
 * Damage Feedback Formatters
 *
 * Pure helpers for the event-log + action-panel damage feedback
 * surface. Decouples human-readable summary generation from the
 * `EventLogDisplay` component so consumers (action panel, replay,
 * post-battle report) can reuse the same wording.
 * The texts carry no signs: the row or toast that shows one has an icon.
 */

import type {
  IDamageAppliedPayload,
  IPilotHitPayload,
  IUnitDestroyedPayload,
  ICriticalHitResolvedPayload,
} from '@/types/gameplay';

import { STRUCTURE_ALONE } from '@/types/unit/AerospaceArcTypes';
import { plural } from '@/utils/formatting/plural';
import { pilotAfterHit } from '@/utils/gameplay/crewSeats';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';

/**
 * Format a single `DamageApplied` payload as a human-readable log
 * entry. Caller resolves unit ids → designations.
 */
export function formatDamageEntry(
  payload: IDamageAppliedPayload,
  resolveUnitName: (unitId: string) => string,
): string {
  const target = resolveUnitName(payload.unitId);
  const location = humanLocation(payload.location);
  if (payload.location === STRUCTURE_ALONE) {
    // An opponent's view leaves out what the sheet says.
    const left =
      payload.structureRemaining === undefined
        ? ''
        : `, ${payload.structureRemaining} left`;
    return `${target} loses ${payload.damage} structural integrity${left}`;
  }
  if (payload.location === PLATOON_LOCATION) {
    const left =
      payload.structureRemaining === undefined
        ? ''
        : `, ${payload.structureRemaining} left`;
    return `${target}: Platoon loses ${plural(payload.damage, 'trooper')}${left}`;
  }
  const trooper = trooperIndexOf(payload.location);
  if (trooper !== undefined) {
    const after = payload.locationDestroyed
      ? 'and is killed'
      : payload.armorRemaining === undefined
        ? ''
        : `${payload.armorRemaining} armor left`;
    const join = payload.locationDestroyed ? ' ' : after && ', ';
    return `${target}: Trooper ${trooper + 1} takes ${payload.damage} damage${join}${after}`;
  }
  const base = `${target} took ${payload.damage} damage to ${location}`;
  if (payload.locationDestroyed) {
    return `${base} — location destroyed`;
  }
  // Hidden from the viewer, or an old recording's blow that did no damage.
  if (payload.structureRemaining === undefined) {
    return `${target} was hit for ${payload.damage} damage to ${location}`;
  }
  if (payload.armorRemaining === 0 && payload.structureRemaining > 0) {
    return `${base} — armor breached, structure ${payload.structureRemaining} remaining`;
  }
  return `${base} (${payload.armorRemaining} armor / ${payload.structureRemaining} structure left)`;
}

/**
 * An engine runs on until its third slot is gone, so a lost slot is a hit; the
 * unit's own row says when the engine is destroyed.
 */
export function criticalOutcome(payload: {
  readonly componentType?: string;
  readonly destroyed: boolean;
  readonly effect?: string;
  readonly weaponId?: string;
}): 'destroyed' | 'hit' | 'jammed' {
  // Older jams name no gun; their component name already says jammed.
  if (payload.effect === 'weapon_jammed' && payload.weaponId) return 'jammed';
  return payload.destroyed && payload.componentType !== 'engine'
    ? 'destroyed'
    : 'hit';
}

/**
 * Format a `CriticalHitResolved` payload; calls out the destroyed component
 * when relevant.
 */
export function formatCriticalEntry(
  payload: ICriticalHitResolvedPayload,
  resolveUnitName: (unitId: string) => string,
): string {
  const target = resolveUnitName(payload.unitId);
  const location = humanLocation(payload.location);
  return `Critical: ${payload.componentName} ${criticalOutcome(payload)} in ${target}'s ${location}`;
}

/** Who the wound knocked out: "pilot and gunner", or nothing. */
export function knockedOutWords({
  consciousnessCheckPassed,
  knockedOutRoles,
}: Pick<
  IPilotHitPayload,
  'consciousnessCheckPassed' | 'knockedOutRoles'
>): string {
  if (knockedOutRoles) return knockedOutRoles.join(' and ').toLowerCase();
  return consciousnessCheckPassed === false ? 'pilot' : '';
}

/**
 * Format a `PilotHit` payload with the wound count and consciousness state.
 */
export function formatPilotHitEntry(
  payload: IPilotHitPayload,
  resolveUnitName: (unitId: string) => string,
): string {
  const target = resolveUnitName(payload.unitId);
  const cause = payload.source.replace(/_/g, ' ');
  const out = knockedOutWords(payload);
  const conscious = out ? ` — ${out} unconscious` : '';
  const { hits, killed } = pilotAfterHit(payload);
  if (killed) {
    // Of a crew the others may live on, awake or not.
    const others = payload.pilotExtraHits ? conscious : '';
    return `Pilot killed · ${target} (${hits} wounds, ${cause})${others}`;
  }
  return `${payload.knockedOutRoles ? 'Crew' : 'Pilot'} takes ${payload.wounds} hit${payload.wounds === 1 ? '' : 's'} (${hits}/6 wounds, ${cause})${conscious}`;
}

/**
 * Format a `UnitDestroyed` payload and its cause. The fog-of-war
 * reduced form (`{unitId}` only, out-of-LOS destruction) has no cause.
 */
export function formatUnitDestroyedEntry(
  payload: Pick<IUnitDestroyedPayload, 'unitId'> &
    Partial<Pick<IUnitDestroyedPayload, 'cause'>>,
  resolveUnitName: (unitId: string) => string,
): string {
  const target = resolveUnitName(payload.unitId);
  if (payload.cause === undefined) return `${target} destroyed`;
  return `${target} destroyed (${humanCause(payload.cause)})`;
}

/**
 * Convert `'left_torso_rear'` → `'Left Torso (Rear)'`, etc. Pure
 * presentational helper — kept here so the event-log + action-panel
 * + post-battle screens all show the same wording.
 */
export function humanLocation(location: string): string {
  const isRear = location.endsWith('_rear');
  const base = isRear ? location.slice(0, -5) : location;
  const titled = base
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return isRear ? `${titled} (Rear)` : titled;
}

export function humanCause(cause: string): string {
  switch (cause) {
    case 'damage':
      return 'cumulative damage';
    case 'ammo_explosion':
      return 'ammo explosion';
    case 'pilot_death':
      return 'pilot death';
    case 'shutdown':
      return 'shutdown';
    case 'ct_destroyed':
      return 'center torso destroyed';
    default:
      return cause.replace(/_/g, ' ');
  }
}

/**
 * Did this `PilotHit` payload kill the pilot? 6+ wounds → dead per
 * BattleTech canon.
 */
export function isPilotKilled(payload: IPilotHitPayload): boolean {
  return pilotAfterHit(payload).killed;
}

/**
 * Did this `PilotHit` payload knock the pilot, or one of a crew, unconscious
 * (without killing them)?
 */
export function isPilotUnconscious(payload: IPilotHitPayload): boolean {
  return !isPilotKilled(payload) && knockedOutWords(payload) !== '';
}
