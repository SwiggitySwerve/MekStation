/**
 * Aerospace Critical Hits
 *
 * Per the change proposal:
 *   2  = nothing
 *   3  = crew stunned
 *   4-5 = cargo / fuel hit
 *   6-7 = avionics (+1 to-hit on all subsequent attacks)
 *   8-9 = engine hit (+5 heat, can destroy on repeat)
 *  10-11 = control surfaces (-1 thrust)
 *   12 = catastrophic (destroyed)
 *
 * Fuel hits bleed 5 fuel points + carry an ignition chance (simplified here
 * to a deterministic "5 fuel lost" consequence).
 *
 * @spec openspec/changes/add-aerospace-combat-behavior/tasks.md (section 5)
 */

import { AerospaceArc } from '../../../types/unit/AerospaceInterfaces';
import { defaultD6Roller, roll2d6, type D6Roller } from '../diceTypes';
import {
  AerospaceEventType,
  type AerospaceEvent,
  type IComponentDestroyedEvent,
  type IUnitDestroyedEvent,
} from './events';
import { type IAerospaceCombatState, MAX_ENGINE_HITS } from './state';

// ============================================================================
// Types
// ============================================================================

export type AerospaceCritCategory =
  | 'none'
  | 'crewStunned'
  | 'cargo'
  | 'fuel'
  | 'avionics'
  | 'engine'
  | 'controlSurfaces'
  | 'catastrophic';

export interface IAerospaceCriticalResult {
  readonly state: IAerospaceCombatState;
  readonly rolled: boolean;
  readonly rollTotal: number;
  readonly dice: readonly [number, number];
  readonly category: AerospaceCritCategory;
  readonly events: readonly AerospaceEvent[];
}

export interface IResolveAerospaceCriticalHitParams {
  readonly unitId: string;
  readonly arc: AerospaceArc;
  readonly state: IAerospaceCombatState;
  readonly diceRoller?: D6Roller;
}

// ============================================================================
// Roll → category
// ============================================================================

export function categoriseCritRoll(total: number): AerospaceCritCategory {
  if (total <= 2) return 'none';
  if (total === 3) return 'crewStunned';
  if (total <= 5) return Math.random() < 0.5 ? 'cargo' : 'fuel'; // unused; resolver overrides
  if (total <= 7) return 'avionics';
  if (total <= 9) return 'engine';
  if (total <= 11) return 'controlSurfaces';
  return 'catastrophic';
}

/**
 * Deterministic variant — the 4-5 slot picks `cargo` or `fuel` based on
 * `cargoOrFuel`: when `cargoOrFuel` is truthy (e.g. odd tiebreak roll), pick
 * `fuel`; otherwise `cargo`. This keeps the resolver deterministic under an
 * injected roller.
 */
export function categoriseCritRollDeterministic(
  total: number,
  cargoOrFuel: boolean,
): AerospaceCritCategory {
  if (total <= 2) return 'none';
  if (total === 3) return 'crewStunned';
  if (total <= 5) return cargoOrFuel ? 'fuel' : 'cargo';
  if (total <= 7) return 'avionics';
  if (total <= 9) return 'engine';
  if (total <= 11) return 'controlSurfaces';
  return 'catastrophic';
}

// ============================================================================
// Apply category to state
// ============================================================================

const categoryStateAppliers: Partial<
  Record<
    AerospaceCritCategory,
    (state: IAerospaceCombatState) => IAerospaceCombatState
  >
> = {
  crewStunned: (state) => ({ ...state, crewStunned: true }),
  fuel: (state) => ({
    ...state,
    fuelRemaining: Math.max(0, state.fuelRemaining - 5),
  }),
  avionics: (state) => ({ ...state, avionicsDamaged: true }),
  engine: (state) => {
    const engineHits = (state.engineHits ?? 0) + 1;
    // TWGameManager.java:21845-21858: the last hit destroys the aircraft.
    return engineHits >= MAX_ENGINE_HITS
      ? { ...state, engineHits, destroyed: true }
      : { ...state, engineHits };
  },
  controlSurfaces: (state) => ({
    ...state,
    thrustPenalty: state.thrustPenalty + 1,
  }),
  catastrophic: (state) => ({ ...state, destroyed: true, currentSI: 0 }),
};

/** What one critical result does, when it lands and when it is carried on. */
export function applyAerospaceCritical(
  state: IAerospaceCombatState,
  category: AerospaceCritCategory,
): IAerospaceCombatState {
  return categoryStateAppliers[category]?.(state) ?? state;
}

const eventComponentsByCategory: Partial<
  Record<AerospaceCritCategory, IComponentDestroyedEvent['component']>
> = {
  crewStunned: 'crewStunned',
  cargo: 'cargo',
  fuel: 'fuel',
  avionics: 'avionics',
  engine: 'engine',
  controlSurfaces: 'controlSurfaces',
  catastrophic: 'catastrophic',
};

function categoryToEventComponent(
  category: AerospaceCritCategory,
): IComponentDestroyedEvent['component'] | undefined {
  return eventComponentsByCategory[category];
}

// ============================================================================
// Resolve
// ============================================================================

export function resolveAerospaceCriticalHit(
  params: IResolveAerospaceCriticalHitParams,
): IAerospaceCriticalResult {
  const roller: D6Roller = params.diceRoller ?? defaultD6Roller;
  const roll = roll2d6(roller);

  // For the 4-5 band we need a deterministic tiebreak. Reuse the roller.
  const tiebreak = roller();
  const cargoOrFuel = tiebreak % 2 === 1; // odd → fuel, even → cargo
  const category = categoriseCritRollDeterministic(roll.total, cargoOrFuel);

  const newState = applyAerospaceCritical(params.state, category);
  const events: AerospaceEvent[] = [];

  const component = categoryToEventComponent(category);
  if (component) {
    const ev: IComponentDestroyedEvent = {
      type: AerospaceEventType.COMPONENT_DESTROYED,
      unitId: params.unitId,
      component,
      arc: params.arc,
    };
    events.push(ev);
  }

  if (newState.destroyed && !params.state.destroyed) {
    const ev: IUnitDestroyedEvent = {
      type: AerospaceEventType.UNIT_DESTROYED,
      unitId: params.unitId,
      cause: category === 'engine' ? 'engine_destroyed' : 'catastrophic_crit',
    };
    events.push(ev);
  }

  return {
    state: newState,
    rolled: true,
    rollTotal: roll.total,
    dice: [roll.dice[0], roll.dice[1]],
    category,
    events,
  };
}
