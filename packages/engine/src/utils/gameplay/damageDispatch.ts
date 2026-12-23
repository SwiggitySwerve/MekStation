/**
 * Damage-Resolution Dispatcher
 *
 * Routes a damage-application call to the correct per-unit-type pipeline.
 * Mech targets go through the existing `resolveDamage` mech pipeline; vehicle
 * targets go through `vehicleResolveDamage` (motive-damage, no adjacent
 * transfer, etc.); battle-armor targets go through `battleArmorResolveDamage`
 * (per-trooper armor pool, one-hit-at-a-time distribution, no crits).
 * This is the entry point the combat engine should call once multiple unit
 * types are present on the battlefield.
 */

import {
  IBattleArmorCombatState,
  IBattleArmorResolveDamageResult,
  IVehicleCombatState,
  IVehicleHitLocationResult,
  IVehicleResolveDamageResult,
} from '@/types/gameplay';

import type { IResolveDamageResult, IUnitDamageState } from './damage/types';

import {
  battleArmorResolveDamage,
  IBattleArmorResolveDamageOptions,
} from './battlearmor/damage';
import { resolveDamage } from './damage/resolve';
import {
  IVehicleResolveDamageOptions,
  vehicleResolveDamage,
} from './vehicleDamage';

// =============================================================================
// Target discriminator
// =============================================================================

interface IDamageDispatchMechInput {
  readonly kind: 'mech';
  readonly state: IUnitDamageState;
  readonly location: Parameters<typeof resolveDamage>[1];
  readonly damage: number;
}

interface IDamageDispatchVehicleInput {
  readonly kind: 'vehicle';
  readonly state: IVehicleCombatState;
  readonly hit: IVehicleHitLocationResult;
  readonly damage: number;
  readonly options?: IVehicleResolveDamageOptions;
}

/**
 * Battle-armor dispatch input. Unlike mechs/vehicles, BA damage is a LIST of
 * atomic hits (cluster weapons pre-resolve to N 1-damage missiles, etc.) —
 * each hit picks its own random surviving trooper.
 */
interface IDamageDispatchBattleArmorInput {
  readonly kind: 'battlearmor';
  readonly state: IBattleArmorCombatState;
  /** Per-hit damage list. A single 5-damage shot passes `[5]`. */
  readonly perHitDamage: readonly number[];
  readonly options?: IBattleArmorResolveDamageOptions;
}

type DamageDispatchInput =
  | IDamageDispatchMechInput
  | IDamageDispatchVehicleInput
  | IDamageDispatchBattleArmorInput;

interface IDamageDispatchMechResult {
  readonly kind: 'mech';
  readonly state: IUnitDamageState;
  readonly result: IResolveDamageResult['result'];
}

interface IDamageDispatchVehicleResult {
  readonly kind: 'vehicle';
  readonly state: IVehicleCombatState;
  readonly result: IVehicleResolveDamageResult;
}

interface IDamageDispatchBattleArmorResult {
  readonly kind: 'battlearmor';
  readonly state: IBattleArmorCombatState;
  readonly result: IBattleArmorResolveDamageResult;
}

type DamageDispatchResult =
  | IDamageDispatchMechResult
  | IDamageDispatchVehicleResult
  | IDamageDispatchBattleArmorResult;

// =============================================================================
// Dispatch
// =============================================================================

/**
 * Route a damage application to the appropriate resolver and return a
 * discriminated result. Callers switch on `result.kind` to unwrap the
 * unit-type-specific state + result.
 */
export function dispatchDamage(
  input: DamageDispatchInput,
): DamageDispatchResult {
  if (input.kind === 'mech') {
    const resolved = resolveDamage(input.state, input.location, input.damage);
    return {
      kind: 'mech',
      state: resolved.state,
      result: resolved.result,
    };
  }

  if (input.kind === 'vehicle') {
    const resolved = vehicleResolveDamage(
      input.state,
      input.hit,
      input.damage,
      input.options,
    );
    return {
      kind: 'vehicle',
      state: resolved.state,
      result: resolved,
    };
  }

  // BA path — per-trooper one-hit-at-a-time distribution (no mech-style crits).
  const resolved = battleArmorResolveDamage(
    input.state,
    input.perHitDamage,
    input.options,
  );
  return {
    kind: 'battlearmor',
    state: resolved.state,
    result: resolved,
  };
}
