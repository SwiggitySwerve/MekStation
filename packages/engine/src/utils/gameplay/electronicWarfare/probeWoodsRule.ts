/**
 * The optional rule "Active Probes See Through Woods", off by default:
 * MegaMek's `tacops_bap` (TO:AR 6th p.97). The to-hit relief it gives is
 * `toHit/probeRelief.ts`.
 */
import type { IGameState } from '@/types/gameplay';

export const PROBES_SEE_THROUGH_WOODS = 'probes_see_through_woods';

/** What the opening adds to the battle's first state when the rule is on. */
export function seedProbeWoodsRule(
  optionalRules: readonly string[] | undefined,
): Pick<IGameState, 'probesSeeThroughWoods'> {
  return optionalRules?.includes(PROBES_SEE_THROUGH_WOODS)
    ? { probesSeeThroughWoods: true }
    : {};
}
