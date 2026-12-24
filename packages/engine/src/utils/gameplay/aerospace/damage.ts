/**
 * Damage to an aircraft: the armor of the arc, then half of what is left off
 * the structure, never another arc. It rolls for a critical after a 12 to hit,
 * damage above the arc's threshold and damage to the structure, each by itself
 * (MegaMek 48fcb2f64 TWDamageManager.java:1501-1642, TWGameManager.java:23091-
 * 23133).
 */

import type { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';

import { absorbWithArmor, type ArmorHitKind } from '../damage/specialArmor';
import { type D6Roller, defaultD6Roller } from '../diceTypes';
import {
  type IEdgeSpend,
  spendAircraftEdge,
} from '../spaModifiers/edgeTriggers';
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
  /** The last point of Edge spent on this hit. */
  readonly edge?: IEdgeSpend;
  /** The critical rolls, in order. */
  readonly criticals: readonly IAerospaceCriticalResult[];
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
  /** The attack rolled a 12 and this is its first hit. */
  readonly luckyHit?: boolean;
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
      criticals: [],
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

  // ---- 2. Half of the rest off the structure, at least 1 ----
  const siLost = Math.round(excess / 2);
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
      halvedFrom: excess,
    };
    events.push(siEvent);
  }

  // ---- 3. The critical rolls ----
  const criticals: IAerospaceCriticalResult[] = [];
  let unit = params.unit ?? {};
  // The threshold is a tenth of the full armor, rounded up (Aero.java:1728).
  const threshold = Math.ceil(
    getArcArmor({ ...state, armorByArc: state.armorByArcMax }, arc) / 10,
  );
  // Edge saves the pilot of a 12 from every critical of the hit, as MegaMek
  // returns there (TWGameManager.java:23091-23106).
  let edge =
    params.luckyHit && params.location
      ? spendAircraftEdge(unit, 'edge_when_aero_lucky_crit')
      : undefined;
  const causes = [
    params.luckyHit === true,
    armorAbsorbed + siLost > threshold,
    siLost > 0,
  ].filter(Boolean);
  for (const _cause of params.location && !edge ? causes : []) {
    if (state.destroyed || state.currentSI <= 0) break;
    const critical = resolveAerospaceCriticalHit({
      unitId,
      arc,
      state,
      location: params.location!,
      unit,
      diceRoller: roller,
    });
    state = critical.state;
    criticals.push(critical);
    events.push(...critical.events);
    edge = critical.edge ?? edge;
    unit = afterCritical(unit, critical);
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
  } else if (state.destroyed && !params.state.destroyed) {
    // A critical destroyed it: engine or fuel.
    destroyedThisHit = true;
  }

  return {
    state,
    armorAbsorbed,
    siLost,
    destroyedThisHit,
    criticals,
    events,
    ...(edge && { edge }),
  };
}

/** The aircraft as the next critical of the hit finds it. */
function afterCritical(
  unit: IStruckAircraft,
  { ammunition, edge, gun }: IAerospaceCriticalResult,
): IStruckAircraft {
  return {
    ...unit,
    ...(gun && {
      destroyedEquipment: [...(unit.destroyedEquipment ?? []), gun.id],
    }),
    ...(ammunition && {
      ammoState: {
        ...unit.ammoState,
        [ammunition.binId]: { ...ammunition, remainingRounds: 0 },
      },
    }),
    ...(edge && { edgePointsRemaining: edge.edgePointsRemaining }),
  };
}

// Re-export so consumers can import from one module.
export type { IComponentDestroyedEvent };
