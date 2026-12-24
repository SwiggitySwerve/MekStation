/** Who enters water without a piloting roll. */

import { MovementType, type MovementMotiveMode } from '@/types/gameplay';
import { usesCoreWater } from '@/utils/gameplay/coreRules';

/**
 * Motive modes that never roll for entering water: MegaMek 48fcb2f64
 * `Entity.checkWaterMove` (L9615-L9641) skips hover, VTOL, naval, hydrofoil,
 * submarine, UMU, biped/quad swim and WiGE movement.
 */
export const WATER_ENTRY_EXEMPT_MODES: ReadonlySet<MovementMotiveMode> =
  new Set([
    'hover',
    'vtol',
    'naval',
    'hydrofoil',
    'submarine',
    'umu',
    'biped_swim',
    'quad_swim',
    'wige',
  ]);

/**
 * Under the Core water house rule a unit that walked this turn enters water
 * without a roll; running, jumping and not having moved still roll
 * (CoreRulesPSR.java:267-273, Entity.java:9662-9668).
 */
export function isFreeWaterEntry(
  optionalRules: readonly string[] | undefined,
  movedBy: MovementType | undefined,
): boolean {
  return usesCoreWater(optionalRules) && movedBy === MovementType.Walk;
}
