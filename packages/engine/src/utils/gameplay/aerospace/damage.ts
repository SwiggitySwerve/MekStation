/**
 * Aerospace Damage Resolver
 *
 * Armor-arc → SI damage chain. Unlike mech damage, aerospace damage never
 * transfers between arcs — excess damage converts to SI damage at 10% efficiency
 * (`floor(excess / 10)`), and SI destruction destroys the whole unit.
 */

import type { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';

import { absorbWithArmor, type ArmorHitKind } from '../damage/specialArmor';
import { type D6Roller, defaultD6Roller } from '../diceTypes';
import {
  resolveAerospaceCriticalHit,
  type IAerospaceCriticalResult,
  type IAerospaceLocationRoll,
  type IStruckAircraft,
} from './criticalHits';
import {
  AerospaceEventType,
  type AerospaceEvent,
  type IComponentDestroyedEvent,
  type ISIReducedEvent,
  type IUnitDestroyedEvent,
} from './events';
import { getArcArmor, setArcArmor, type IAerospaceCombatState } from './state';

// ============================================================================
// Public result shape
// ============================================================================

export interface IAerospaceDamageResult {
  /** The updated combat state (armor / SI / flags). */
  readonly state: IAerospaceCombatState;
  /** How much damage was absorbed by arc armor. */
  readonly armorAbsorbed: number;
  /** How many SI points were removed. */
  readonly siLost: number;
  /** True when this damage event caused SI to reach 0. */
  readonly destroyedThisHit: boolean;
  /** Resolved crit result, if TAC / SI-exposing damage triggered one. */
  readonly critical?: IAerospaceCriticalResult;
  /** All events emitted by this damage event, in order. */
  readonly events: readonly AerospaceEvent[];
}

// ============================================================================
// Configuration for a damage call
// ============================================================================

export interface IAerospaceResolveDamageParams {
  /** Unit-id string used in events. */
  readonly unitId: string;
  /** Current combat state. */
  readonly state: IAerospaceCombatState;
  /** Arc the damage landed against (post-hit-location resolution). */
  readonly arc: AerospaceArc;
  /** Incoming raw damage (before armor / SI distribution). */
  readonly damage: number;
  /** The arc's armor type, when it is one that changes the damage it takes. */
  readonly armorType?: string;
  /** What the hit is, where armor cares. */
  readonly hitKind?: ArmorHitKind;
  /**
   * True when the hit was a `TAC` (hit-location roll of 2 or 12).
   * TAC ALWAYS triggers a critical-hit check.
   */
  readonly isTAC?: boolean;
  /**
   * The hit location roll, which names what a critical strikes. Damage that
   * no location roll placed has no critical.
   */
  readonly location?: IAerospaceLocationRoll;
  /** The struck unit's guns, pilot and CASE, for a critical. */
  readonly unit?: IStruckAircraft;
  /** Injectable d6 roller for crit dice. */
  readonly diceRoller?: D6Roller;
}

// ============================================================================
// Resolver
// ============================================================================

/**
 * Apply aerospace damage to arc armor then SI. Returns a new combat state plus
 * a collected list of aerospace events. Damage does NOT transfer between arcs.
 */
export function aerospaceResolveDamage(
  params: IAerospaceResolveDamageParams,
): IAerospaceDamageResult {
  const { unitId, arc, damage } = params;
  const roller = params.diceRoller ?? defaultD6Roller;
  const events: AerospaceEvent[] = [];

  if (damage <= 0) {
    return {
      state: params.state,
      armorAbsorbed: 0,
      siLost: 0,
      destroyedThisHit: false,
      events,
    };
  }

  let state = params.state;

  // ---- 1. Absorb against arc armor ----
  const currentArmor = getArcArmor(state, arc);
  const { armorDamage: armorAbsorbed, remainingDamage: excess } =
    absorbWithArmor(currentArmor, damage, params.armorType, params.hitKind);

  if (armorAbsorbed > 0) {
    state = {
      ...state,
      armorByArc: setArcArmor(
        state.armorByArc,
        arc,
        currentArmor - armorAbsorbed,
      ),
    };
  }

  // ---- 2. Convert excess to SI ----
  let siLost = 0;
  if (excess > 0) {
    siLost = Math.floor(excess / 10);
    if (siLost > 0) {
      const previousSI = state.currentSI;
      const newSI = Math.max(0, previousSI - siLost);
      state = { ...state, currentSI: newSI };
      const siEvent: ISIReducedEvent = {
        type: AerospaceEventType.SI_REDUCED,
        unitId,
        previousSI,
        newSI,
        damageApplied: siLost,
      };
      events.push(siEvent);
    }
  }

  // ---- 3. Critical-hit check on TAC or SI-exposing damage ----
  let critical: IAerospaceCriticalResult | undefined;
  const siWasExposed = excess > 0; // armor was gone and damage bled into SI
  if (params.location && (params.isTAC || siWasExposed)) {
    critical = resolveAerospaceCriticalHit({
      unitId,
      arc,
      state,
      location: params.location,
      unit: params.unit,
      diceRoller: roller,
    });
    state = critical.state;
    for (const evt of critical.events) {
      events.push(evt);
    }
  }

  // ---- 4. Destruction check ----
  let destroyedThisHit = false;
  if (!state.destroyed && state.currentSI <= 0) {
    // A gun's explosion can take the last of the structure.
    state = { ...state, currentSI: 0, destroyed: true };
    destroyedThisHit = true;
    const ev: IUnitDestroyedEvent = {
      type: AerospaceEventType.UNIT_DESTROYED,
      unitId,
      cause: 'si_zero',
    };
    events.push(ev);
  } else if (state.destroyed && critical) {
    // The critical itself destroyed it: engine or fuel.
    destroyedThisHit = true;
  }

  return {
    state,
    armorAbsorbed,
    siLost,
    destroyedThisHit,
    critical,
    events,
  };
}

// Re-export so consumers can import from one module.
export type { IComponentDestroyedEvent };
