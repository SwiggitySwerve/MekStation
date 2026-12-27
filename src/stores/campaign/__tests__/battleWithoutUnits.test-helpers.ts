import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { emptyCombatOutcome } from './emptyCombatOutcome.test-helpers';

/** A battle result with no units, with the fields a suite sets for itself. */
export function battleWithoutUnits(
  matchId: string,
  overrides: Partial<Omit<ICombatOutcome, 'matchId' | 'report'>> = {},
  report: Partial<ICombatOutcome['report']> = {},
): ICombatOutcome {
  const base = emptyCombatOutcome(matchId);
  return { ...base, ...overrides, report: { ...base.report, ...report } };
}
