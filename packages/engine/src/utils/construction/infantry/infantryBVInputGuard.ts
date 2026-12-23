/**
 * Single owner for Conventional Infantry construction BV input count guards.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKInfantryFile.java:78-87 & ConvInfantry.java:2724-2726 (required integer
 *   squad_size and squadn; internal troopers = squadSize * squadCount).
 * - BVCalculator.java:235-239 & InfantryBVCalculator.java:58-65,120-180,232-242
 *   (only live destroyed carcasses return 0 BV; constructed platoons require
 *   positive integer squad/trooper counts and never return field-gun-only BV
 *   for an empty platoon).
 * - BLKInfantryFile.java:197-203 & ConvInfantry.java:1302-1365 (custom armor
 *   damageDivisor is a positive finite double, defaulting to 1.0 when absent;
 *   no speculative floor above 0).
 */
import type { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

export interface InfantryStateBVGuardInput {
  readonly platoonComposition: unknown;
  readonly secondaryWeaponCount?: unknown;
  readonly damageDivisor?: unknown;
  readonly bvOffense?: IInfantry['bvOffense'];
  readonly fieldGuns?: unknown;
}

export interface ValidatedInfantryStateBVInputs {
  readonly squads: number;
  readonly troopersPerSquad: number;
  readonly totalTroopers: number;
  readonly secondaryWeaponCount: number;
  readonly damageDivisor?: number;
  readonly fieldGuns: readonly IInfantryFieldGun[];
}

export interface InfantryCalculatorBVGuardInput {
  readonly totalTroopers: unknown;
  readonly damageDivisor?: unknown;
  readonly sourceOffense?: IInfantry['bvOffense'];
}

function requireIntegerAtLeast(
  value: unknown,
  field: string,
  min: number,
): number {
  if (value === undefined) {
    throw new Error(`Missing required Infantry BV input: ${field}`);
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < min
  ) {
    const qualifier =
      min === 1 ? 'a positive integer' : 'a non-negative integer';
    throw new Error(
      `Invalid Infantry BV input: ${field} must be ${qualifier} (received ${String(value)})`,
    );
  }
  return value;
}

function optionalNonNegativeInteger(value: unknown, field: string): number {
  if (value === undefined) return 0;
  return requireIntegerAtLeast(value, field, 0);
}

function optionalPositiveFinite(
  value: unknown,
  field: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(
      `Invalid Infantry BV input: ${field} must be a positive finite number (received ${String(value)})`,
    );
  }
  return value;
}

function assertValidSourceOffenseCounts(source: IInfantry['bvOffense']): void {
  if (source === undefined) return;
  if (source.runMP !== undefined) {
    requireIntegerAtLeast(source.runMP, 'bvOffense.runMP', 0);
  }
  if (source.jumpMP !== undefined) {
    requireIntegerAtLeast(source.jumpMP, 'bvOffense.jumpMP', 0);
  }
  if (source.umuMP !== undefined) {
    requireIntegerAtLeast(source.umuMP, 'bvOffense.umuMP', 0);
  }
  requireIntegerAtLeast(source.mp, 'bvOffense.mp', 0);
  requireIntegerAtLeast(
    source.secondaryShooters,
    'bvOffense.secondaryShooters',
    0,
  );
}

/**
 * Validate construction platoon counts at the Infantry state/unit BV boundary
 * so missing, empty, negative, nonfinite, or fractional counts fail closed
 * individually (including double-negative or fractional pairs whose product
 * happens to be a positive integer).
 */
export function assertValidInfantryStateBVInputs(
  input: InfantryStateBVGuardInput,
): ValidatedInfantryStateBVInputs {
  if (
    input.platoonComposition === null ||
    typeof input.platoonComposition !== 'object'
  ) {
    throw new Error('Missing required Infantry BV input: platoonComposition');
  }
  const comp = input.platoonComposition as {
    readonly squads?: unknown;
    readonly troopersPerSquad?: unknown;
  };
  const squads = requireIntegerAtLeast(
    comp.squads,
    'platoonComposition.squads',
    1,
  );
  const troopersPerSquad = requireIntegerAtLeast(
    comp.troopersPerSquad,
    'platoonComposition.troopersPerSquad',
    1,
  );
  const secondaryWeaponCount = optionalNonNegativeInteger(
    input.secondaryWeaponCount,
    'secondaryWeaponCount',
  );
  const damageDivisor = optionalPositiveFinite(
    input.damageDivisor,
    'damageDivisor',
  );
  assertValidSourceOffenseCounts(input.bvOffense);

  if (input.fieldGuns !== undefined && !Array.isArray(input.fieldGuns)) {
    throw new Error('Invalid Infantry BV input: fieldGuns must be an array');
  }

  return {
    squads,
    troopersPerSquad,
    totalTroopers: squads * troopersPerSquad,
    secondaryWeaponCount,
    damageDivisor,
    fieldGuns: (input.fieldGuns ?? []) as readonly IInfantryFieldGun[],
  };
}

/**
 * Validate direct `calculateInfantryBV` inputs using the same single-owner
 * count predicates (leaves per-weapon / field-gun partial estimators untouched).
 */
export function assertValidInfantryCalculatorBVInputs(
  input: InfantryCalculatorBVGuardInput,
): { readonly totalTroopers: number } {
  const totalTroopers = requireIntegerAtLeast(
    input.totalTroopers,
    'totalTroopers',
    1,
  );
  optionalPositiveFinite(input.damageDivisor, 'damageDivisor');
  assertValidSourceOffenseCounts(input.sourceOffense);
  return { totalTroopers };
}
