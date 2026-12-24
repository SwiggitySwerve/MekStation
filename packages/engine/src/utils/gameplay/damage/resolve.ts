import {
  type CombatLocation,
  getTransferCombatLocation,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from '../diceTypes';
import type { ArmorHitKind } from './specialArmor';
import type { IResolveDamageResult, IUnitDamageState } from './types';

import { absorbWithShields } from '../shields';
import { finalizeDamageResolution } from './finalize';
import {
  applyDamageToLocation,
  applyDamageWithTransfer,
  applyInternalDamageWithTransfer,
} from './location';
import { phaseDamageField } from './specialArmor';

/**
 * The hit after any shield in its way, then armor and structure
 * (TWDamageManager.java:862-890). The first location records what the shields
 * took, which counts toward the phase's damage; a hit they stop entirely still
 * lists its location, with no damage.
 */
function applyShieldedDamage(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  options: {
    readonly hitKind?: ArmorHitKind;
    readonly shields?: boolean;
  },
) {
  // The shields stand before the location the hit ends up on.
  let struck = location;
  while (state.destroyedLocations.includes(struck)) {
    const next = getTransferCombatLocation(struck);
    if (!next) break;
    struck = next;
  }
  const shielded =
    options.shields && state.shields && damage > 0
      ? absorbWithShields(
          {
            ...state.shields,
            criticalSlotManifest:
              state.criticalContext?.manifest ??
              state.shields.criticalSlotManifest,
          },
          struck,
          damage,
        )
      : undefined;
  if (!shielded || shielded.absorbed.length === 0) {
    return {
      ...applyDamageWithTransfer(state, location, damage, options.hitKind),
      remaining: damage,
    };
  }
  const applied =
    shielded.damage > 0
      ? applyDamageWithTransfer(
          state,
          location,
          shielded.damage,
          options.hitKind,
        )
      : (({ state: untouched, result }) => ({
          state: untouched,
          results: [result],
        }))(applyDamageToLocation(state, struck, 0));
  // At least one: the damage is positive here, or the struck location alone.
  const first = itemAt(applied.results, 0);
  const rest = applied.results.slice(1);
  const stopped = damage - shielded.damage;
  return {
    state: applied.state,
    results: [
      {
        ...first,
        phaseDamage:
          (phaseDamageField(first).phaseDamage ?? first.damage) + stopped,
        shieldAbsorbed: shielded.absorbed,
      },
      ...rest,
    ],
    remaining: shielded.damage,
  };
}

/**
 * Resolve a damage application.
 *
 * The optional `roller` parameter threads a deterministic `D6Roller`
 * through the dice path so unit/scenario tests can reproduce exact crit
 * sequences. When omitted, the function falls back to production random
 * behavior inside the lower-level roll helpers.
 */
export function resolveDamage(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  roller?: D6Roller,
  options: {
    readonly rollCriticalHits?: boolean;
    /** What the hit is, for armor that treats it differently. */
    readonly hitKind?: ArmorHitKind;
    /** A blow or shot, which a shield may stop; never a fall or explosion. */
    readonly shields?: boolean;
  } = {},
): IResolveDamageResult {
  const {
    state: stateAfterDamage,
    results: locationDamages,
    remaining,
  } = applyShieldedDamage(state, location, damage, options);

  return finalizeDamageResolution({
    initialState: state,
    stateAfterDamage,
    location,
    originalDamage: remaining,
    locationDamages,
    roller,
    applyHeadPilotDamage: true,
    rollCriticalHits: options.rollCriticalHits ?? true,
  });
}

/**
 * Resolve damage that bypasses armor and starts at internal structure.
 * Ammo explosions use this path: MegaMek marks ammo-explosion damage as
 * direct-to-IS and handles armor blowout separately from the structure
 * cascade.
 */
export function resolveInternalDamage(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  roller?: D6Roller,
  options: {
    readonly applyHeadPilotDamage?: boolean;
    readonly rollCriticalHits?: boolean;
  } = {},
): IResolveDamageResult {
  const { state: stateAfterDamage, results: locationDamages } =
    applyInternalDamageWithTransfer(state, location, damage);

  return finalizeDamageResolution({
    initialState: state,
    stateAfterDamage,
    location,
    originalDamage: damage,
    locationDamages,
    roller,
    applyHeadPilotDamage: options.applyHeadPilotDamage ?? true,
    rollCriticalHits: options.rollCriticalHits ?? true,
  });
}
