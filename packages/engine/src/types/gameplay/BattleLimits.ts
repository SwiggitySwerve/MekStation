/** Numeric limits shared by match admission and development battle records.
 */
import { z } from 'zod';

export const MAX_BATTLE_RADIUS = 50;
export const MAX_BATTLE_TURN_LIMIT = 200;

export const battleRadiusSchema = z
  .number()
  .finite()
  .int()
  .min(1)
  .max(MAX_BATTLE_RADIUS);
export const battleSeedSchema = z.uint32();

/** A zero turn limit means elimination without a deadline. */
export function battleTurnLimitSchema(minimum: 0 | 1): z.ZodNumber {
  return z.number().finite().int().min(minimum).max(MAX_BATTLE_TURN_LIMIT);
}
