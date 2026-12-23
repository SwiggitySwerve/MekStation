/**
 * Single owner for Battle Armor construction BV input count guards.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKBattleArmorFile.java:81-84,113-137 (required integer trooper count,
 *   cruiseMP, and non-negative armor; optional jumpingMP).
 * - BattleArmor.java:348-363,816-828 & BattleArmorBVCalculator.java:196-206
 *   (shootingStrength divides squad BV; constructed squads require >= 1
 *   trooper; only live in-combat carcasses yield 0 BV via BVCalculator.java:235-239).
 * - BattleArmorBVCalculator.java:269-270 (explicit 0 armor is valid: 1 + 0 * rate).
 */
import type { IBattleArmorMountedEquipment } from '@/types/unit/PersonnelInterfaces';

export interface BattleArmorBVGuardInput {
  readonly squadSize: unknown;
  readonly armorPerTrooper: unknown;
  readonly groundMP: unknown;
  readonly jumpMP?: unknown;
  readonly umuMP?: unknown;
  readonly equipment?: unknown;
}

export interface ValidatedBattleArmorBVInputs {
  readonly squadSize: number;
  readonly armorPerTrooper: number;
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
  readonly equipment: readonly IBattleArmorMountedEquipment[];
}

function requireIntegerAtLeast(
  value: unknown,
  field: string,
  min: number,
): number {
  if (value === undefined) {
    throw new Error(`Missing required BattleArmor BV input: ${field}`);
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
      `Invalid BattleArmor BV input: ${field} must be ${qualifier} (received ${String(value)})`,
    );
  }
  return value;
}

function optionalNonNegativeInteger(value: unknown, field: string): number {
  if (value === undefined) return 0;
  return requireIntegerAtLeast(value, field, 0);
}

/**
 * Validate required and optional construction counts at the Battle Armor BV
 * boundary before mount projection or BV arithmetic runs.
 */
export function assertValidBattleArmorBVInputs(
  input: BattleArmorBVGuardInput,
): ValidatedBattleArmorBVInputs {
  const squadSize = requireIntegerAtLeast(input.squadSize, 'squadSize', 1);
  const armorPerTrooper = requireIntegerAtLeast(
    input.armorPerTrooper,
    'armorPerTrooper',
    0,
  );
  const groundMP = requireIntegerAtLeast(input.groundMP, 'groundMP', 0);
  const jumpMP = optionalNonNegativeInteger(input.jumpMP, 'jumpMP');
  const umuMP = optionalNonNegativeInteger(input.umuMP, 'umuMP');

  if (input.equipment !== undefined && !Array.isArray(input.equipment)) {
    throw new Error('Invalid BattleArmor BV input: equipment must be an array');
  }

  return {
    squadSize,
    armorPerTrooper,
    groundMP,
    jumpMP,
    umuMP,
    equipment: (input.equipment ??
      []) as readonly IBattleArmorMountedEquipment[],
  };
}
