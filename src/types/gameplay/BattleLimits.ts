/** Numeric limits shared by match admission and development battle records.
 * @spec openspec/specs/game-session-management/spec.md
 */
import { z } from 'zod';

export const battleRadiusSchema = z.number().finite().int().min(1).max(50);
export const battleSeedSchema = z.uint32();

/** A zero turn limit means elimination without a deadline. */
export function battleTurnLimitSchema(minimum: 0 | 1): z.ZodNumber {
  return z.number().finite().int().min(minimum).max(200);
}
