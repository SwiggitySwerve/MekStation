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
/** Hexes from the middle of a rectangle to its side, as many at most. */
export const battleHalfWidthSchema = battleRadiusSchema;
export const battleSeedSchema = z.uint32();

/** Which map of a ready-made terrain a battle is fought on. */
const MAX_MAP_NUMBER = 999_999;
export const mapNumberSchema = z.number().int().min(1).max(MAX_MAP_NUMBER);
export const newMapNumber = (): number =>
  1 + Math.floor(Math.random() * MAX_MAP_NUMBER);

/** A zero turn limit means elimination without a deadline. */
export function battleTurnLimitSchema(minimum: 0 | 1): z.ZodNumber {
  return z.number().finite().int().min(minimum).max(MAX_BATTLE_TURN_LIMIT);
}
