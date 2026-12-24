/**
 * The house rule, off by default, that counts enemy ECM between two units at
 * the two ends of the line only (CoreRulesEquipment.java:125-131, MegaMek
 * 48fcb2f64a1b). Without it every hex on the line counts
 * (TWRulesEquipment.java:158-160). `isLineUnderECM` reads it from the state.
 */
import type { IGameState } from '@/types/gameplay';

export const ECM_LINE_ENDS_ONLY = 'ecm_line_ends_only';

/** What the opening adds to the battle's first state when the rule is on. */
export function seedEcmLineRule(
  optionalRules: readonly string[] | undefined,
): Pick<IGameState, 'ecmLineEndsOnly'> {
  return optionalRules?.includes(ECM_LINE_ENDS_ONLY)
    ? { ecmLineEndsOnly: true }
    : {};
}
