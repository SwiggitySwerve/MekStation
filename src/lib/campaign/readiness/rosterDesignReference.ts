import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

/**
 * True when the ref and the roster's recorded source agree about which
 * authority owns this unit. A canonical-source unit carrying a `custom-`
 * ref (or the reverse) is a recorded mismatch — `admitCanonicalExactReference`
 * already refuses to launch it, and resolving it by prefix alone would
 * quietly hand it the other authority's maxima.
 */
export function refMatchesRecordedSource(
  unitRef: string,
  unitSource: unknown,
): boolean {
  const parsed = parseRosterUnitSource(unitSource);
  if (parsed.kind === 'invalid' || !unitRef) return false;
  try {
    return (parsed.source === 'custom') === isCustomCombatReference(unitRef);
  } catch {
    // A qualified reference such as "vehicles:" has no id.
    return false;
  }
}
