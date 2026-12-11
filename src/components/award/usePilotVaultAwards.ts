import type { IPilotAward } from '@/types/award';

import { usePilotById } from '@/stores/usePilotStore';

const NO_AWARDS: readonly IPilotAward[] = [];

/**
 * The pilot's earned awards from the pilot vault (`IPilot.awards`), the one
 * award record. One entry per awardId; `timesEarned` counts repeats.
 */
export function usePilotVaultAwards(pilotId: string): readonly IPilotAward[] {
  return usePilotById(pilotId)?.awards ?? NO_AWARDS;
}
